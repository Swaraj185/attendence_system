import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import ResultCard from "../components/ResultCard";
import VideoPanel from "../components/VideoPanel";
import { useSecurity } from "../context/SecurityContext";
import { useSocketContext } from "../context/SocketContext";

function MobileAttendancePage() {
  const CAPTURE_SIZE = 160;
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const resultCardRef = useRef(null);

  const [searchParams] = useSearchParams();
  const courseCode = searchParams.get("course") || "";
  const teacherId = searchParams.get("teacher") || "";

  const { securityLevel, securityLabel } = useSecurity();
  const { socket, isConnected, lastError } = useSocketContext();

  const [studentName, setStudentName] = useState("");
  const [name, setName] = useState("-");
  const [confidence, setConfidence] = useState(0);
  const [status, setStatus] = useState("Ready");
  const [attendanceSaved, setAttendanceSaved] = useState(false);
  const [resultMessage, setResultMessage] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [spoofWarning, setSpoofWarning] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [gpsStatus, setGpsStatus] = useState(""); // 'loading' | 'ready' | 'error'

  // Start camera on mount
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
        }
      } catch (error) {
        setCameraError(error.message || "Unable to access camera.");
      }
    }
    startCamera();
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Socket result handler
  useEffect(() => {
    if (!socket) return undefined;

    const onSocketResult = (payload) => {
      resultCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

      if (!isScanning || attendanceSaved) return;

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
        setResultMessage(payload?.message || "Sorry, person not found.");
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
        setResultMessage("No face detected.");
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
        setStatus("Timeout");
        setAttendanceSaved(false);
        setResultMessage(payload?.message || "Recognition request timed out.");
        setSpoofWarning("");
        setIsScanning(false);
      }
    };

    socket.on("result", onSocketResult);
    return () => socket.off("result", onSocketResult);
  }, [socket, isScanning, attendanceSaved]);

  // ✅ Get GPS coordinates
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
    if (!studentName.trim()) {
      setResultMessage("Please enter your name before scanning.");
      return;
    }
    if (!teacherId) {
      setResultMessage("Invalid QR code. Teacher ID is missing.");
      return;
    }
    if (!courseCode) {
      setResultMessage("No course found. Please scan a valid QR code.");
      return;
    }
    if (!socket || !isConnected) {
      setResultMessage("Socket is offline. Please wait for reconnection.");
      return;
    }

    // ✅ Get GPS before doing anything else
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

    socket.emit("frame", {
      image,
      userId: teacherId,
      courseCode,
      securityLevel,
      studentLat: studentCoords.lat,
      studentLng: studentCoords.lng,
    });
  };

  return (
    <main className="mobile-attendance-page">
      <section className="mobile-attendance-page__hero">
        <span className="mobile-attendance-page__eyebrow">Mobile Attendance</span>
        <h1>Scan and Mark Attendance</h1>
        <p>
          {courseCode
            ? `Course: ${courseCode} — Security: ${securityLabel}`
            : "No course selected. Please scan a valid QR code."}
        </p>
      </section>

      {/* Student name input */}
      <div className="mobile-attendance-page__name-input">
        <label htmlFor="student-name">Your Name</label>
        <input
          id="student-name"
          type="text"
          placeholder="Enter your full name"
          value={studentName}
          onChange={(e) => setStudentName(e.target.value)}
          disabled={isScanning}
        />
      </div>

      {/* GPS status indicator */}
      <div className="mobile-attendance-page__gps-status">
        {gpsStatus === "loading" && <p>📍 Getting your location...</p>}
        {gpsStatus === "ready" && <p>✅ Location acquired</p>}
        {gpsStatus === "error" && <p>⚠️ Location access denied. Please enable GPS.</p>}
      </div>

      <div className="page-grid live-grid">
        <div className="live-grid__camera">
          <VideoPanel
            videoRef={videoRef}
            canvasRef={canvasRef}
            title="Live Camera Feed"
          />
          <button
            type="button"
            className="button button--secondary live-grid__start"
            onClick={handleStart}
            disabled={isScanning || !courseCode || !studentName.trim()}
          >
            {isScanning ? "Scanning..." : "Start"}
          </button>
        </div>

        <div className="page-grid live-grid__side">
          <div ref={resultCardRef} className="live-grid__result">
            {spoofWarning ? (
              <section
                className="panel penalty-card"
                role="alert"
                aria-live="assertive"
              >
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

          <section className="panel hero-panel live-grid__mode">
            <div className="panel__header">
              <h3>Recognition Mode</h3>
            </div>
            <p>
              {courseCode
                ? `Single-frame recognition is active for ${courseCode}. Security mode: ${securityLabel}. Must be within 100m of classroom.`
                : "No course selected. Please scan a valid QR code."}
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}

export default MobileAttendancePage;