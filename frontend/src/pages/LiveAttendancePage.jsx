import { useEffect, useRef, useState } from "react";
import CoursePanel from "../components/CoursePanel";
import ResultCard from "../components/ResultCard";
import VideoPanel from "../components/VideoPanel";
import { useAuth } from "../context/AuthContext";
import { useCourse } from "../context/CourseContext";
import { useSecurity } from "../context/SecurityContext";
import { useSocketContext } from "../context/SocketContext";

function LiveAttendancePage({ courseCodeOverride }) {
  const CAPTURE_SIZE = 160;
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const resultCardRef = useRef(null);
  const { user } = useAuth();
  const { selectedCourseCode: contextCourseCode, selectedCourse: contextCourse } = useCourse();
  const { securityLevel, securityLabel } = useSecurity();
  const { socket, isConnected, lastError } = useSocketContext();
  const [name, setName] = useState("-");
  const [confidence, setConfidence] = useState(0);
  const [status, setStatus] = useState("Ready");
  const [attendanceSaved, setAttendanceSaved] = useState(false);
  const [resultMessage, setResultMessage] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [spoofWarning, setSpoofWarning] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [gpsStatus, setGpsStatus] = useState(""); // 'loading' | 'ready' | 'error'

  const selectedCourseCode = courseCodeOverride || contextCourseCode;
  const selectedCourse = courseCodeOverride
    ? contextCourse?.courseCode === courseCodeOverride
      ? contextCourse
      : { courseCode: courseCodeOverride, courseName: "" }
    : contextCourse;

  useEffect(() => {
    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: "user" },
          audio: false,
        });
        mediaStreamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setIsStreaming(true);
        }
      } catch (error) {
        setCameraError(error.message || "Unable to access webcam.");
      }
    }

    startCamera();

    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (!socket) {
      return undefined;
    }

    const onSocketResult = (payload) => {
      console.log("Socket result payload:", payload);
      resultCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

      if (!isScanning || attendanceSaved) {
        return;
      }

      if (payload?.status === "processing") {
        setResultMessage(payload?.message || "Recognition is already in progress.");
        setStatus("Scanning");
        return;
      }

      if (payload?.status === "error") {
        setName("-");
        setConfidence(0);
        setStatus("Ready");
        setAttendanceSaved(false);
        setResultMessage(payload?.message || "Recognition failed.");
        setSpoofWarning("");
        setIsScanning(false);
        return;
      }

      const similarity =
        typeof payload?.similarity === "number"
          ? payload.similarity
          : typeof payload?.confidence === "number"
            ? payload.confidence
            : 0;

      if (payload?.status === "not registered") {
        setName("-");
        setConfidence(similarity * 100);
        setStatus("Not Registered");
        setAttendanceSaved(false);
        setResultMessage(payload?.message || "No students registered in the selected course.");
        setSpoofWarning("");
        setIsScanning(false);
        return;
      }

      if (payload?.status === "not matched") {
        setName("-");
        setConfidence(similarity * 100);
        setStatus("Not Matched");
        setAttendanceSaved(false);
        setResultMessage(payload?.message || "Sorry, person not found");
        setSpoofWarning("");
        setIsScanning(false);
        return;
      }

      if (payload?.status === "spoof detected") {
        setName("-");
        setConfidence(typeof payload?.realConfidence === "number" ? payload.realConfidence * 100 : 0);
        setStatus("Spoof Detected");
        setAttendanceSaved(false);
        setResultMessage(payload?.message || "Anti-spoofing blocked this face.");
        setSpoofWarning("Proxy detected. 3 attendance will be penalised.");
        setIsScanning(false);
        return;
      }

      if (payload?.status === "no face detected") {
        setName("-");
        setConfidence(0);
        setStatus("No Face Detected");
        setAttendanceSaved(false);
        setResultMessage("No face detected");
        setSpoofWarning("");
        setIsScanning(false);
        return;
      }

      if (payload?.status === "matched") {
        setName(payload?.name || "-");
        setConfidence(similarity * 100);
        setStatus("Recognized");
        setAttendanceSaved(Boolean(payload?.attendanceSaved));
        setResultMessage(payload?.message || "");
        setSpoofWarning("");
        setIsScanning(false);
        return;
      }

      if (payload?.status === "timeout") {
        setName("-");
        setConfidence(0);
        setResultMessage(payload?.message || "Recognition request timed out.");
        setStatus("Timeout");
        setAttendanceSaved(false);
        setSpoofWarning("");
        setIsScanning(false);
      }
    };

    socket.on("result", onSocketResult);

    return () => {
      socket.off("result", onSocketResult);
    };
  }, [socket, attendanceSaved, isScanning]);

  // ✅ GPS location helper (same as MobileAttendancePage)
  const getLocation = () => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("Geolocation is not supported by your browser."));
        return;
      }
      setGpsStatus("loading");
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setGpsStatus("ready");
          resolve({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
        },
        () => {
          setGpsStatus("error");
          reject(new Error("Location access denied. Please allow location access and try again."));
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });
  };

  const handleStart = async () => {
    if (!user?.id) {
      setResultMessage("Please log in again before starting recognition.");
      return;
    }
    if (!selectedCourseCode) {
      setResultMessage("Please select a course before starting recognition.");
      return;
    }
    if (!socket || !isConnected) {
      setResultMessage("Socket is offline. Please wait for reconnection.");
      return;
    }

    // ✅ Get GPS before capturing frame
    let studentCoords;
    try {
      studentCoords = await getLocation();
    } catch (err) {
      setResultMessage(err.message);
      return;
    }

    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas || video.readyState < 2) {
      setResultMessage("Camera is not ready yet.");
      return;
    }

    setName("-");
    setConfidence(0);
    setStatus("Scanning");
    setAttendanceSaved(false);
    setResultMessage("");
    setSpoofWarning("");
    setIsScanning(true);
    resultCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

    canvas.width = CAPTURE_SIZE;
    canvas.height = CAPTURE_SIZE;
    const context = canvas.getContext("2d");
    context.drawImage(video, 0, 0, CAPTURE_SIZE, CAPTURE_SIZE);

    const image = canvas.toDataURL("image/jpeg", 0.8);

    // ✅ Now includes studentLat and studentLng
    socket.emit("frame", {
      image,
      userId: user.id,
      courseCode: selectedCourseCode,
      securityLevel,
      studentLat: studentCoords.lat,
      studentLng: studentCoords.lng,
    });
  };

  return (
    <div className="page-grid live-grid">
      <div className="live-grid__camera">
        <VideoPanel videoRef={videoRef} canvasRef={canvasRef} title="Live Camera Feed" />

        {/* ✅ GPS status indicator */}
        <div className="live-grid__gps-status">
          {gpsStatus === "loading" && <p>📍 Getting your location...</p>}
          {gpsStatus === "ready" && <p>✅ Location acquired</p>}
          {gpsStatus === "error" && <p>⚠️ Location access denied. Please enable GPS.</p>}
        </div>

        <button
          type="button"
          className="button button--secondary live-grid__start"
          onClick={handleStart}
          disabled={isScanning}
        >
          {isScanning ? "Scanning..." : "Start"}
        </button>
      </div>
      <div className="page-grid live-grid__side">
        <div ref={resultCardRef} className="live-grid__result">
          {spoofWarning ? (
            <section className="panel penalty-card" role="alert" aria-live="assertive">
              <span className="penalty-card__eyebrow">Security Violation</span>
              <h3>Proxy Detected</h3>
              <p>{spoofWarning}</p>
            </section>
          ) : null}
          <ResultCard
            result={{ name, confidence, status, attendanceSaved }}
            error={cameraError || lastError || resultMessage}
          />
        </div>
        <div className="live-grid__course">
          <CoursePanel />
        </div>
        <section className="panel hero-panel live-grid__mode">
          <div className="panel__header">
            <h3>Recognition Mode</h3>
          </div>
          <p>
            {selectedCourse
              ? `Single-frame recognition is active for ${selectedCourse.courseCode}${selectedCourse.courseName ? ` - ${selectedCourse.courseName}` : ""}. Security mode: ${securityLabel}.`
              : `Select a course, then press Start to capture one frame and recognize a student locally. Security mode: ${securityLabel}.`}
          </p>
        </section>
      </div>
    </div>
  );
}

export default LiveAttendancePage;