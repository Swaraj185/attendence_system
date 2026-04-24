import base64
import io
import math
import os
import sys
import threading
from datetime import datetime
from pathlib import Path

import requests
from bson import ObjectId
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_socketio import SocketIO, emit
from PIL import Image
from pymongo import MongoClient

load_dotenv()

ROOT_DIR = Path(__file__).resolve().parents[1]
MODEL_DIR = ROOT_DIR / "facerecserver" / "facerecserver"
if str(MODEL_DIR) not in sys.path:
    sys.path.insert(0, str(MODEL_DIR))

import infer  # noqa: E402

MONGODB_URI = os.getenv("MONGODB_URI", "mongodb://localhost:27017")
DB_NAME = os.getenv("DB_NAME", "attendance_system")
ATTENDANCE_THRESHOLD = float(os.getenv("ATTENDANCE_THRESHOLD", "0.65"))
ATTENDANCE_PERCENTAGE_TARGET = float(os.getenv("ATTENDANCE_PERCENTAGE_TARGET", "75"))
ANTISPOOF_API_URL = os.getenv("ANTISPOOF_API_URL", "https://nexalaya.tech/modelv2/predict")
ANTISPOOF_TIMEOUT = int(os.getenv("ANTISPOOF_TIMEOUT", "15"))
ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
PORT = int(os.getenv("PORT", "5000"))
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "admin123")
GPS_RADIUS_METERS = float(os.getenv("GPS_RADIUS_METERS", "300"))

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", "attendance-secret")
CORS(app)
socketio = SocketIO(
    app,
    cors_allowed_origins="*",
    ping_timeout=20,
    ping_interval=10,
    async_mode="threading",
)

mongo_client = MongoClient(MONGODB_URI)
db = mongo_client[DB_NAME]
accounts_collection = db["accounts"]
courses_collection = db["courses"]
students_collection = db["users"]
attendance_collection = db["attendance"]
frame_processing_lock = threading.Lock()

for collection, index_name in (
    (students_collection, "name_1"),
    (attendance_collection, "name_1_date_1"),
    (courses_collection, "courseCode_1"),
):
    try:
        collection.drop_index(index_name)
    except Exception:
        pass

accounts_collection.create_index("email", unique=True)
courses_collection.create_index([("ownerId", 1), ("courseCode", 1)], unique=True)
students_collection.create_index([("ownerId", 1), ("courseCode", 1), ("name", 1)], unique=True)
attendance_collection.create_index([("ownerId", 1), ("courseCode", 1), ("name", 1), ("date", 1)], unique=True)
attendance_collection.create_index([("ownerId", 1), ("courseCode", 1), ("date", 1)])


# ✅ Haversine distance in meters
def haversine_distance_meters(lat1, lng1, lat2, lng2):
    R = 6371000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def get_today_strings():
    now = datetime.now()
    return now.strftime("%Y-%m-%d"), now.strftime("%H:%M")


def normalize_base64_image(image_data: str) -> str:
    if not image_data:
        raise ValueError("Image data is required.")
    if "," in image_data:
        return image_data.split(",", 1)[1]
    return image_data


def decode_base64_image(image_data: str) -> bytes:
    try:
        return base64.b64decode(image_data, validate=True)
    except Exception as exc:
        raise ValueError("Invalid base64 image data.") from exc


def image_from_base64(image_data: str):
    image_bytes = decode_base64_image(image_data)
    try:
        return Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except Exception as exc:
        raise ValueError("Invalid image file.") from exc


def image_bytes_from_base64(image_data: str) -> bytes:
    return decode_base64_image(normalize_base64_image(image_data))


def get_embedding_result(image_data: str):
    image = image_from_base64(image_data)
    embedding, probability = infer.get_embedding_with_prob(image)

    if embedding is None:
        return {
            "status": "no face detected",
            "embedding": None,
            "probability": probability,
        }

    return {
        "status": "detected",
        "embedding": embedding.tolist(),
        "probability": float(probability or 0),
    }


def call_antispoof_api(image_bytes: bytes):
    files = {"image": ("frame.jpg", image_bytes, "image/jpeg")}
    response = requests.post(ANTISPOOF_API_URL, files=files, timeout=ANTISPOOF_TIMEOUT)
    print(f"[ANTISPOOF_API] status_code={response.status_code}")
    print(f"[ANTISPOOF_API] response_text={response.text}")
    response.raise_for_status()

    payload = response.json()
    confidence = payload.get("confidence") or {}
    real_confidence = float(confidence.get("real", 0) or 0)
    fake_confidence = float(confidence.get("fake", 0) or 0)

    return {
        "success": bool(payload.get("success")),
        "label": payload.get("label", ""),
        "realConfidence": real_confidence,
        "fakeConfidence": fake_confidence,
        "facesDetected": payload.get("faces_detected", 0),
        "raw": payload,
    }


def should_run_antispoof(security_level: str, similarity: float):
    normalized_level = (security_level or "heavy").strip().lower()
    if normalized_level == "heavy":
        return True
    if normalized_level == "medium":
        return similarity < 0.5
    return False


def cosine_similarity(embedding_a, embedding_b):
    dot_product = sum(a * b for a, b in zip(embedding_a, embedding_b))
    magnitude_a = math.sqrt(sum(a * a for a in embedding_a))
    magnitude_b = math.sqrt(sum(b * b for b in embedding_b))
    if not magnitude_a or not magnitude_b:
        return 0.0
    return dot_product / (magnitude_a * magnitude_b)


def serialize_document(document):
    if not document:
        return None
    serialized = dict(document)
    if "_id" in serialized:
        serialized["id"] = str(serialized.pop("_id"))
    if isinstance(serialized.get("createdAt"), datetime):
        serialized["createdAt"] = serialized["createdAt"].isoformat()
    return serialized


def get_request_user_id():
    return (request.headers.get("X-User-Id") or "").strip()


def get_owner_id(account):
    return str(account["_id"])


def require_request_user():
    user_id = get_request_user_id()
    if not user_id:
        return None, (jsonify({"message": "Unauthorized request."}), 401)

    if user_id == "admin-local":
        return {"_id": "admin-local", "email": "admin@facetrack.local", "role": "admin"}, None

    try:
        account = accounts_collection.find_one({"_id": ObjectId(user_id)})
    except Exception:
        account = None

    if not account:
        return None, (jsonify({"message": "Invalid user session."}), 401)

    return account, None


def get_course_code_from_request():
    return (request.args.get("courseCode") or request.args.get("course_code") or "").strip().upper()


def require_course(account, course_code=None):
    normalized_course_code = (course_code or get_course_code_from_request() or "").strip().upper()
    if not normalized_course_code:
        return None, (jsonify({"message": "Please select a course."}), 400)

    course = courses_collection.find_one({"ownerId": get_owner_id(account), "courseCode": normalized_course_code})
    if not course:
        return None, (jsonify({"message": "Course not found for this account."}), 404)

    return course, None


def build_attendance_payload(name: str, confidence: float, owner_id: str, owner_email: str, course_code: str):
    date_str, time_str = get_today_strings()
    return {
        "name": name,
        "date": date_str,
        "time": time_str,
        "confidence": round(float(confidence), 4),
        "status": "Present",
        "ownerId": owner_id,
        "ownerEmail": owner_email,
        "courseCode": course_code,
    }


def build_course_query(owner_id: str, course_code: str | None = None):
    query = {"ownerId": owner_id}
    if course_code:
        query["courseCode"] = course_code
    return query


def compute_attendance_percentage_summary(owner_id: str, course_code: str):
    course_query = {"ownerId": owner_id, "courseCode": course_code}
    class_dates = attendance_collection.distinct("date", course_query)
    total_classes = len(class_dates)

    student_rows = list(students_collection.find(course_query))
    summaries = []
    low_attendance_count = 0

    for student in student_rows:
        present_count = attendance_collection.count_documents(
            {"ownerId": owner_id, "courseCode": course_code, "name": student["name"]}
        )
        percentage = round((present_count / total_classes) * 100, 2) if total_classes else 0.0
        if total_classes and percentage < ATTENDANCE_PERCENTAGE_TARGET:
            low_attendance_count += 1

        summaries.append(
            {
                "name": student["name"],
                "courseCode": course_code,
                "presentCount": present_count,
                "totalClasses": total_classes,
                "attendancePercentage": percentage,
                "belowTarget": total_classes > 0 and percentage < ATTENDANCE_PERCENTAGE_TARGET,
            }
        )

    return {
        "totalClasses": total_classes,
        "lowAttendanceCount": low_attendance_count,
        "summaries": summaries,
    }


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "mode": "local-model"})


@app.post("/api/auth/register")
def register_account():
    data = request.get_json(silent=True) or {}
    full_name = (data.get("fullName") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not full_name or not email or not password:
        return jsonify({"message": "All fields are required."}), 400
    if len(password) < 6:
        return jsonify({"message": "Password must be at least 6 characters long."}), 400
    if accounts_collection.find_one({"email": email}):
        return jsonify({"message": "An account with this email already exists."}), 409

    account = {
        "fullName": full_name,
        "email": email,
        "password": password,
        "role": "teacher",
        "createdAt": datetime.utcnow(),
    }
    result = accounts_collection.insert_one(account)

    return jsonify(
        {
            "message": "Registration successful. You can sign in now.",
            "user": {
                "id": str(result.inserted_id),
                "fullName": full_name,
                "email": email,
                "role": "teacher",
            },
        }
    )


@app.post("/api/auth/login")
def auth_login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or data.get("username") or "").strip().lower()
    password = data.get("password", "")

    if not email or not password:
        return jsonify({"message": "Email and password are required."}), 400

    if email in {"admin", "admin@facetrack.local"} and password == ADMIN_PASSWORD:
        return jsonify(
            {
                "success": True,
                "user": {
                    "id": "admin-local",
                    "username": ADMIN_USERNAME,
                    "fullName": "Admin",
                    "email": "admin@facetrack.local",
                    "role": "admin",
                },
            }
        )

    account = accounts_collection.find_one({"email": email, "password": password})
    if not account:
        return jsonify({"success": False, "message": "Invalid credentials"}), 401

    return jsonify(
        {
            "success": True,
            "user": {
                "id": str(account["_id"]),
                "fullName": account.get("fullName", ""),
                "email": account["email"],
                "role": account.get("role", "teacher"),
            },
        }
    )


@app.get("/api/courses")
def get_courses():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    courses = [
        serialize_document(course)
        for course in courses_collection.find({"ownerId": get_owner_id(account)}).sort("courseCode", 1)
    ]
    return jsonify(courses)


@app.post("/api/courses")
def create_course():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    data = request.get_json(silent=True) or {}
    course_code = (data.get("courseCode") or "").strip().upper()
    course_name = (data.get("courseName") or "").strip()

    if not course_code or not course_name:
        return jsonify({"message": "Course code and course name are required."}), 400

    course = {
        "ownerId": get_owner_id(account),
        "ownerEmail": account["email"],
        "courseCode": course_code,
        "courseName": course_name,
        "createdAt": datetime.utcnow(),
    }

    try:
        result = courses_collection.insert_one(course)
    except Exception:
        return jsonify({"message": "This course code already exists for your account."}), 409

    course["id"] = str(result.inserted_id)
    return jsonify({"message": "Course created successfully.", "course": serialize_document(course)})


# ✅ New endpoint — save teacher GPS location for a course
@app.post("/api/course/location")
def save_course_location():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    data = request.get_json(silent=True) or {}
    course_code = (data.get("courseCode") or "").strip().upper()
    lat = data.get("lat")
    lng = data.get("lng")

    if not course_code or lat is None or lng is None:
        return jsonify({"message": "courseCode, lat, and lng are required."}), 400

    try:
        lat = float(lat)
        lng = float(lng)
    except (TypeError, ValueError):
        return jsonify({"message": "lat and lng must be valid numbers."}), 400

    owner_id = get_owner_id(account)
    result = courses_collection.update_one(
        {"ownerId": owner_id, "courseCode": course_code},
        {"$set": {"location": {"lat": lat, "lng": lng}}},
    )

    if result.matched_count == 0:
        return jsonify({"message": "Course not found."}), 404

    return jsonify({"message": "Location saved successfully.", "lat": lat, "lng": lng})


@app.get("/api/dashboard/stats")
def dashboard_stats():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    course, error_response = require_course(account)
    if error_response:
        return error_response

    today, _ = get_today_strings()
    owner_id = get_owner_id(account)
    course_code = course["courseCode"]

    total_students = students_collection.count_documents({"ownerId": owner_id, "courseCode": course_code})
    present_today = attendance_collection.count_documents(
        {"ownerId": owner_id, "courseCode": course_code, "date": today}
    )
    absent_today = max(total_students - present_today, 0)
    summary = compute_attendance_percentage_summary(owner_id, course_code)

    return jsonify(
        {
            "totalStudents": total_students,
            "presentToday": present_today,
            "absentToday": absent_today,
            "date": today,
            "courseCode": course_code,
            "courseName": course.get("courseName", ""),
            "totalClasses": summary["totalClasses"],
            "lowAttendanceCount": summary["lowAttendanceCount"],
            "attendanceTarget": ATTENDANCE_PERCENTAGE_TARGET,
        }
    )


@app.post("/api/students")
def add_student():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    image = data.get("image")
    course_code = (data.get("courseCode") or "").strip().upper()

    if not name or not image or not course_code:
        return jsonify({"message": "Name, course, and image are required."}), 400

    course, error_response = require_course(account, course_code)
    if error_response:
        return error_response

    try:
        base64_image = normalize_base64_image(image)
        embedding_result = get_embedding_result(base64_image)
        if embedding_result["status"] == "no face detected":
            return jsonify({"message": "No face detected in the captured image."}), 400

        owner_id = get_owner_id(account)
        students_collection.update_one(
            {"name": name, "ownerId": owner_id, "courseCode": course["courseCode"]},
            {
                "$setOnInsert": {"createdAt": datetime.utcnow()},
                "$set": {
                    "name": name,
                    "ownerId": owner_id,
                    "ownerEmail": account["email"],
                    "courseCode": course["courseCode"],
                    "courseName": course["courseName"],
                    "embedding": embedding_result["embedding"],
                    "detectionProbability": embedding_result["probability"],
                },
            },
            upsert=True,
        )
        return jsonify({"message": "Student registered successfully with local model."})
    except ValueError as exc:
        return jsonify({"message": str(exc)}), 400
    except Exception as exc:
        return jsonify({"message": f"Registration failed: {exc}"}), 500


@app.get("/api/students")
def get_students():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    course_code = get_course_code_from_request()
    query = build_course_query(get_owner_id(account), course_code or None)
    students = [
        serialize_document(student)
        for student in students_collection.find(query).sort([("courseCode", 1), ("name", 1)])
    ]
    return jsonify(students)


@app.get("/api/students/summary")
def student_summary():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    course, error_response = require_course(account)
    if error_response:
        return error_response

    summary = compute_attendance_percentage_summary(get_owner_id(account), course["courseCode"])
    return jsonify(summary)


@app.get("/api/attendance")
def get_attendance():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    date = request.args.get("date")
    search = request.args.get("search", "").strip()
    course_code = get_course_code_from_request()
    query = build_course_query(get_owner_id(account), course_code or None)

    if date:
        query["date"] = date
    if search:
        query["name"] = {"$regex": search, "$options": "i"}

    records = [
        serialize_document(record)
        for record in attendance_collection.find(query).sort([("date", -1), ("time", -1)])
    ]
    return jsonify(records)


@app.get("/api/attendance/export")
def export_attendance():
    account, error_response = require_request_user()
    if error_response:
        return error_response

    date = request.args.get("date")
    search = request.args.get("search", "").strip()
    course_code = get_course_code_from_request()
    query = build_course_query(get_owner_id(account), course_code or None)

    if date:
        query["date"] = date
    if search:
        query["name"] = {"$regex": search, "$options": "i"}

    rows = [
        serialize_document(record)
        for record in attendance_collection.find(query).sort([("date", -1), ("time", -1)])
    ]
    return jsonify({"rows": rows})


@socketio.on("connect")
def handle_connect():
    print("Socket client connected")
    emit("connection_status", {"connected": True, "message": "Socket connected"})


@socketio.on("disconnect")
def handle_disconnect():
    print("Client disconnected")


@socketio.on("frame")
def handle_frame(data):
    image = (data or {}).get("image")
    user_id = ((data or {}).get("userId") or "").strip()
    course_code = ((data or {}).get("courseCode") or "").strip().upper()
    security_level = ((data or {}).get("securityLevel") or "heavy").strip().lower()
    student_lat = (data or {}).get("studentLat")
    student_lng = (data or {}).get("studentLng")

    if not image:
        emit("result", {"status": "error", "message": "Frame image is missing."})
        return
    if not user_id:
        emit("result", {"status": "error", "message": "Missing user context for attendance."})
        return
    if not course_code:
        emit("result", {"status": "error", "message": "Please select a course before scanning."})
        return

    if user_id == "admin-local":
        account = {"_id": "admin-local", "email": "admin@facetrack.local", "role": "admin"}
    else:
        account = accounts_collection.find_one({"_id": ObjectId(user_id)}) if ObjectId.is_valid(user_id) else None

    if not account:
        emit("result", {"status": "error", "message": "Invalid user context for attendance."})
        return

    # ✅ GPS validation
    if student_lat is None or student_lng is None:
        emit("result", {"status": "error", "message": "Location data missing. Please allow GPS access and try again."})
        return

    try:
        student_lat = float(student_lat)
        student_lng = float(student_lng)
    except (TypeError, ValueError):
        emit("result", {"status": "error", "message": "Invalid location data."})
        return

    course_doc = courses_collection.find_one({"ownerId": user_id, "courseCode": course_code})
    teacher_location = (course_doc or {}).get("location")

    if not teacher_location:
        emit("result", {"status": "error", "message": "Classroom location not set by teacher. Ask your teacher to regenerate the QR code."})
        return

    distance = haversine_distance_meters(
        teacher_location["lat"], teacher_location["lng"],
        student_lat, student_lng,
    )

    if distance > GPS_RADIUS_METERS:
        emit("result", {
            "status": "error",
            "message": f"You are too far from the classroom ({int(distance)}m away). You must be within {int(GPS_RADIUS_METERS)}m to mark attendance.",
        })
        return

    if not frame_processing_lock.acquire(blocking=False):
        emit("result", {"status": "processing", "message": "Recognition already in progress."})
        return

    try:
        base64_image = normalize_base64_image(image)
        image_bytes = image_bytes_from_base64(base64_image)
        detection_result = get_embedding_result(base64_image)

        if detection_result["status"] == "no face detected":
            emit("result", {"status": "no face detected", "message": "No face detected", "similarity": 0})
            return

        owner_id = user_id
        students = list(students_collection.find({"ownerId": owner_id, "courseCode": course_code}))
        if not students:
            emit("result", {"status": "not registered", "message": "No students registered in the selected course.", "similarity": 0})
            return

        live_embedding = detection_result["embedding"]
        best_student = None
        best_similarity = -1.0

        for student in students:
            stored_embedding = student.get("embedding")
            if not stored_embedding:
                continue
            similarity = cosine_similarity(live_embedding, stored_embedding)
            if similarity > best_similarity:
                best_similarity = similarity
                best_student = student

        if not best_student or best_similarity < ATTENDANCE_THRESHOLD:
            emit("result", {"status": "not matched", "message": "Sorry, person not found", "similarity": max(best_similarity, 0)})
            return

        if should_run_antispoof(security_level, best_similarity):
            try:
                antispoof_result = call_antispoof_api(image_bytes)
            except requests.Timeout:
                emit("result", {"status": "error", "message": "Anti-spoofing model timed out. Please try again."})
                return
            except requests.HTTPError as exc:
                status_code = exc.response.status_code if exc.response is not None else None
                if status_code in {422, 442}:
                    emit("result", {"status": "not matched", "message": "Face not found. Please scan again.", "similarity": round(best_similarity, 4), "securityLevel": security_level})
                    return
                emit("result", {"status": "error", "message": f"Anti-spoofing request failed: {exc}"})
                return
            except requests.RequestException as exc:
                emit("result", {"status": "error", "message": f"Anti-spoofing request failed: {exc}"})
                return

            is_real_face = antispoof_result["realConfidence"] >= antispoof_result["fakeConfidence"]
            if antispoof_result["label"] == "fake" or not is_real_face:
                emit("result", {
                    "status": "spoof detected",
                    "message": "Anti-spoofing blocked this face as fake.",
                    "similarity": round(best_similarity, 4),
                    "realConfidence": antispoof_result["realConfidence"],
                    "fakeConfidence": antispoof_result["fakeConfidence"],
                    "securityLevel": security_level,
                })
                return

        date_str, _ = get_today_strings()
        existing = attendance_collection.find_one({
            "ownerId": owner_id,
            "courseCode": course_code,
            "name": best_student["name"],
            "date": date_str,
        })

        attendance_saved = False
        if existing:
            record = existing
        else:
            record = build_attendance_payload(best_student["name"], best_similarity, owner_id, account["email"], course_code)
            record["courseName"] = best_student.get("courseName", "")
            attendance_collection.insert_one(record)
            attendance_saved = True

        emit("result", {
            "status": "matched",
            "name": best_student["name"],
            "similarity": round(best_similarity, 4),
            "probability": detection_result["probability"],
            "attendanceSaved": attendance_saved,
            "attendanceRecord": serialize_document(record),
            "courseCode": course_code,
            "securityLevel": security_level,
            "message": "Attendance marked successfully." if attendance_saved else "Attendance already marked today.",
        })
    except ValueError as exc:
        emit("result", {"status": "error", "message": str(exc)})
    except Exception as exc:
        emit("result", {"status": "error", "message": f"Unexpected error: {exc}"})
    finally:
        if frame_processing_lock.locked():
            frame_processing_lock.release()


if __name__ == "__main__":
    socketio.run(app, host="0.0.0.0", port=PORT, debug=True)