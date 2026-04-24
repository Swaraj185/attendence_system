import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useCourse } from "../context/CourseContext";

const LIVE_ATTENDANCE_BASE_URL = "https://10.86.14.138:5173/mobile-attendance";
const API_BASE = "http://10.86.14.138:5000"; 
// const LIVE_ATTENDANCE_BASE_URL = "https://192.168.137.5:5173/mobile-attendance";

function SharePage() {
  const { courses, loading } = useCourse();
  const { user } = useAuth();
  const [pickedCourseCode, setPickedCourseCode] = useState("");
  const [locationSaved, setLocationSaved] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [locationLoading, setLocationLoading] = useState(false);

  const shareURL =
    pickedCourseCode && user?.id
      ? `${LIVE_ATTENDANCE_BASE_URL}?course=${encodeURIComponent(pickedCourseCode)}&teacher=${encodeURIComponent(user.id)}`
      : LIVE_ATTENDANCE_BASE_URL;

  const QR_CODE_URL = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&data=${encodeURIComponent(shareURL)}`;

  // ✅ Auto-capture teacher GPS when course is picked
  useEffect(() => {
    if (!pickedCourseCode || !user?.id) return;

    setLocationSaved(false);
    setLocationError("");
    setLocationLoading(true);

    if (!navigator.geolocation) {
      setLocationError("Geolocation is not supported by your browser.");
      setLocationLoading(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const response = await fetch(`${API_BASE}/api/course/location`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-User-Id": user.id,
            },
            body: JSON.stringify({
              courseCode: pickedCourseCode,
              lat: position.coords.latitude,
              lng: position.coords.longitude,
            }),
          });

          if (!response.ok) {
            const err = await response.json();
            setLocationError(err.message || "Failed to save location.");
          } else {
            setLocationSaved(true);
          }
        } catch {
          setLocationError("Failed to save location. Check your connection.");
        } finally {
          setLocationLoading(false);
        }
      },
      () => {
        setLocationError("Location access denied. GPS range check won't work for students.");
        setLocationLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [pickedCourseCode, user?.id]);

  return (
    <section className="panel share-panel">
      <div className="panel__header">
        <h3>Share Live Attendance</h3>
      </div>

      <p className="share-panel__text">
        Select a course. Your current location will be saved as the classroom
        location — students must be within {"{"}100m{"}"} to mark attendance.
      </p>

      <div className="share-panel__course-select">
        <label htmlFor="course-select">Select Course</label>
        <select
          id="course-select"
          value={pickedCourseCode}
          onChange={(e) => setPickedCourseCode(e.target.value)}
          disabled={loading}
        >
          <option value="">-- Choose a course --</option>
          {courses.map((course) => (
            <option key={course.courseCode} value={course.courseCode}>
              {course.courseCode} – {course.courseName}
            </option>
          ))}
        </select>
        {loading && <p>Loading courses...</p>}
        {locationLoading && <p>📍 Saving classroom location...</p>}
        {locationSaved && <p>✅ Classroom location saved. QR is ready to share.</p>}
        {locationError && <p className="share-panel__error">⚠️ {locationError}</p>}
      </div>

      <div className="share-panel__qr">
        <img src={QR_CODE_URL} alt="QR code for mobile attendance page" />
      </div>

      <div className="share-panel__linkbox">
        <span>Share URL</span>
        <strong>{shareURL}</strong>
      </div>
    </section>
  );
}

export default SharePage;