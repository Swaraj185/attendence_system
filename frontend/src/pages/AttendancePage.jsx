import { useEffect, useState } from "react";
import { exportAttendance, fetchAttendance, fetchStudentSummary } from "../api/attendance";
import AttendanceTable from "../components/AttendanceTable";
import CoursePanel from "../components/CoursePanel";
import { useCourse } from "../context/CourseContext";

function downloadCsv(rows) {
  const header = ["Name", "Date", "Time", "Confidence", "Status"];
  const lines = rows.map((row) =>
    [row.name, row.date, row.time, row.confidence, row.status]
      .map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`)
      .join(",")
  );

  const csv = [header.join(","), ...lines].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", "attendance-records.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function AttendancePage() {
  const { selectedCourseCode, selectedCourse } = useCourse();
  const [filters, setFilters] = useState({ date: "", search: "" });
  const [records, setRecords] = useState([]);
  const [summary, setSummary] = useState({ totalClasses: 0, lowAttendanceCount: 0, summaries: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const loadAttendance = async () => {
    if (!selectedCourseCode) {
      setRecords([]);
      setSummary({ totalClasses: 0, lowAttendanceCount: 0, summaries: [] });
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [attendanceRows, summaryRows] = await Promise.all([
        fetchAttendance({ ...filters, courseCode: selectedCourseCode }),
        fetchStudentSummary({ courseCode: selectedCourseCode }),
      ]);
      setRecords(attendanceRows);
      setSummary(summaryRows);
      setError("");
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAttendance();
  }, [selectedCourseCode]);

  const rowCountLabel = `${records.length} record${records.length === 1 ? "" : "s"}`;

  const handleFilterChange = (event) => {
    const { name, value } = event.target;
    setFilters((current) => ({ ...current, [name]: value }));
  };

  const handleExport = async () => {
    try {
      const data = await exportAttendance({ ...filters, courseCode: selectedCourseCode });
      downloadCsv(data.rows);
    } catch (exportError) {
      setError(exportError.message);
    }
  };

  return (
    <div className="page-grid">
      <CoursePanel />

      <section className="panel">
        <div className="panel__header">
          <h3>Filters</h3>
          <span>{rowCountLabel}</span>
        </div>
        <div className="filters">
          <label>
            Date
            <input type="date" name="date" value={filters.date} onChange={handleFilterChange} />
          </label>
          <label>
            Search by Name
            <input
              type="text"
              name="search"
              value={filters.search}
              onChange={handleFilterChange}
              placeholder="Search student"
            />
          </label>
          <div className="filters__actions">
            <button type="button" className="button button--primary" onClick={loadAttendance} disabled={loading}>
              {loading ? "Loading..." : "Apply Filters"}
            </button>
            <button type="button" className="button button--secondary" onClick={handleExport}>
              Export CSV
            </button>
          </div>
        </div>
        {error ? <div className="alert alert--danger">{error}</div> : null}
      </section>

      <section className="panel hero-panel">
        <div className="panel__header">
          <h3>Course Summary</h3>
        </div>
        <p>
          {selectedCourse
            ? `${selectedCourse.courseCode} has ${summary.totalClasses} class session${
                summary.totalClasses === 1 ? "" : "s"
              } recorded. ${summary.lowAttendanceCount} student${
                summary.lowAttendanceCount === 1 ? "" : "s"
              } are currently below the 75% attendance target.`
            : "Select a course to review attendance records and attendance percentage."}
        </p>
      </section>

      <AttendanceTable rows={records} />
    </div>
  );
}

export default AttendancePage;
