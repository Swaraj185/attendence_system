import { useEffect, useState } from "react";
import { fetchDashboardStats } from "../api/attendance";
import CoursePanel from "../components/CoursePanel";
import StatCard from "../components/StatCard";
import { useCourse } from "../context/CourseContext";

function DashboardPage() {
  const { selectedCourseCode, selectedCourse } = useCourse();
  const [stats, setStats] = useState({
    totalStudents: 0,
    presentToday: 0,
    absentToday: 0,
    date: "",
    totalClasses: 0,
    lowAttendanceCount: 0,
    attendanceTarget: 75,
  });
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadStats() {
      if (!selectedCourseCode) {
        setStats({
          totalStudents: 0,
          presentToday: 0,
          absentToday: 0,
          date: "",
          totalClasses: 0,
          lowAttendanceCount: 0,
          attendanceTarget: 75,
        });
        return;
      }

      try {
        const data = await fetchDashboardStats({ courseCode: selectedCourseCode });
        setStats(data);
        setError("");
      } catch (loadError) {
        setError(loadError.message);
      }
    }

    loadStats();
  }, [selectedCourseCode]);

  return (
    <div className="page-grid">
      <CoursePanel allowCreate />

      <section className="stats-grid">
        <StatCard title="Total Students" value={stats.totalStudents} accent="primary" />
        <StatCard title="Present Today" value={stats.presentToday} accent="success" />
        <StatCard title="Absent Today" value={stats.absentToday} accent="danger" />
        <StatCard title={`Below ${stats.attendanceTarget}%`} value={stats.lowAttendanceCount} accent="danger" />
      </section>

      <section className="panel hero-panel">
        <div className="panel__header">
          <h3>Daily Snapshot</h3>
        </div>
        {selectedCourse ? (
          <p>
            Course <strong>{selectedCourse.courseCode}</strong> ({selectedCourse.courseName}) has{" "}
            <strong>{stats.totalClasses}</strong> class session
            {stats.totalClasses === 1 ? "" : "s"} tracked so far. Attendance for{" "}
            <strong>{stats.date || "today"}</strong> updates whenever a student is recognized.
          </p>
        ) : (
          <p>Create or select a course to begin registering students and taking attendance.</p>
        )}
        {error ? <div className="alert alert--danger">{error}</div> : null}
      </section>
    </div>
  );
}

export default DashboardPage;
