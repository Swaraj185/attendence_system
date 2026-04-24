import { useState } from "react";
import { useCourse } from "../context/CourseContext";

function CoursePanel({ allowCreate = false }) {
  const { courses, selectedCourseCode, selectCourseCode, addCourse, loading } = useCourse();
  const [formData, setFormData] = useState({ courseCode: "", courseName: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleCreate = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await addCourse(formData);
      setMessage(response.message);
      setFormData({ courseCode: "", courseName: "" });
    } catch (createError) {
      setError(createError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel course-panel">
      <div className="panel__header">
        <h3>Course</h3>
      </div>

      <div className="course-panel__controls">
        <label>
          Selected Course
          <select
            value={selectedCourseCode}
            onChange={(event) => selectCourseCode(event.target.value)}
            disabled={loading}
          >
            <option value="">Select course</option>
            {courses.map((course) => (
              <option key={course.id || course.courseCode} value={course.courseCode}>
                {course.courseCode} - {course.courseName}
              </option>
            ))}
          </select>
        </label>
      </div>

      {allowCreate ? (
        <form className="course-form" onSubmit={handleCreate}>
          <label>
            Course Code
            <input
              type="text"
              value={formData.courseCode}
              onChange={(event) =>
                setFormData((current) => ({ ...current, courseCode: event.target.value.toUpperCase() }))
              }
              placeholder="CS101"
              required
            />
          </label>
          <label>
            Course Name
            <input
              type="text"
              value={formData.courseName}
              onChange={(event) => setFormData((current) => ({ ...current, courseName: event.target.value }))}
              placeholder="Data Structures"
              required
            />
          </label>
          {message ? <div className="alert alert--success">{message}</div> : null}
          {error ? <div className="alert alert--danger">{error}</div> : null}
          <button type="submit" className="button button--primary" disabled={saving}>
            {saving ? "Saving..." : "Create Course"}
          </button>
        </form>
      ) : null}
    </section>
  );
}

export default CoursePanel;
