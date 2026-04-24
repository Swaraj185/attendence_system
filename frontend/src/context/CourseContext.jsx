import { createContext, useContext, useEffect, useState } from "react";
import { createCourse, fetchCourses } from "../api/attendance";
import { useAuth } from "./AuthContext";

const CourseContext = createContext(null);

function getStorageKey(userId) {
  return `attendance-selected-course-${userId}`;
}

export function CourseProvider({ children }) {
  const { user } = useAuth();
  const [courses, setCourses] = useState([]);
  const [selectedCourseCode, setSelectedCourseCode] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user?.id) {
      setCourses([]);
      setSelectedCourseCode("");
      return;
    }

    const storedCourse = localStorage.getItem(getStorageKey(user.id)) || "";
    setSelectedCourseCode(storedCourse);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) {
      return;
    }

    async function loadCourses() {
      setLoading(true);
      try {
        const courseRows = await fetchCourses();
        setCourses(courseRows);

        const storedCourse = localStorage.getItem(getStorageKey(user.id)) || "";
        const hasStored = courseRows.some((course) => course.courseCode === storedCourse);
        const fallbackCourse = courseRows[0]?.courseCode || "";
        const nextCourse = hasStored ? storedCourse : fallbackCourse;

        setSelectedCourseCode(nextCourse);
        if (nextCourse) {
          localStorage.setItem(getStorageKey(user.id), nextCourse);
        }
      } catch {
        setCourses([]);
        setSelectedCourseCode("");
      } finally {
        setLoading(false);
      }
    }

    loadCourses();
  }, [user?.id]);

  const selectCourseCode = (courseCode) => {
    setSelectedCourseCode(courseCode);
    if (user?.id) {
      localStorage.setItem(getStorageKey(user.id), courseCode);
    }
  };

  const addCourse = async (payload) => {
    const response = await createCourse(payload);
    const nextCourses = [...courses, response.course].sort((a, b) => a.courseCode.localeCompare(b.courseCode));
    setCourses(nextCourses);
    selectCourseCode(response.course.courseCode);
    return response;
  };

  const selectedCourse = courses.find((course) => course.courseCode === selectedCourseCode) || null;

  return (
    <CourseContext.Provider
      value={{
        courses,
        selectedCourse,
        selectedCourseCode,
        selectCourseCode,
        addCourse,
        loading,
      }}
    >
      {children}
    </CourseContext.Provider>
  );
}

export function useCourse() {
  const context = useContext(CourseContext);
  if (!context) {
    throw new Error("useCourse must be used within CourseProvider");
  }
  return context;
}
