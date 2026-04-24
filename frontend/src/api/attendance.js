import { apiRequest } from "./client";

export function loginUser(payload) {
  return apiRequest("/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function registerAccount(payload) {
  return apiRequest("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchDashboardStats(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.courseCode) {
    searchParams.set("courseCode", params.courseCode);
  }
  const query = searchParams.toString();
  return apiRequest(`/dashboard/stats${query ? `?${query}` : ""}`);
}

export function createStudent(payload) {
  return apiRequest("/students", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchStudents(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.courseCode) {
    searchParams.set("courseCode", params.courseCode);
  }
  const query = searchParams.toString();
  return apiRequest(`/students${query ? `?${query}` : ""}`);
}

export function fetchStudentSummary(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.courseCode) {
    searchParams.set("courseCode", params.courseCode);
  }
  const query = searchParams.toString();
  return apiRequest(`/students/summary${query ? `?${query}` : ""}`);
}

export function fetchCourses() {
  return apiRequest("/courses");
}

export function createCourse(payload) {
  return apiRequest("/courses", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchAttendance(params = {}) {
  const searchParams = new URLSearchParams();

  if (params.date) {
    searchParams.set("date", params.date);
  }
  if (params.search) {
    searchParams.set("search", params.search);
  }
  if (params.courseCode) {
    searchParams.set("courseCode", params.courseCode);
  }

  const query = searchParams.toString();
  return apiRequest(`/attendance${query ? `?${query}` : ""}`);
}

export function exportAttendance(params = {}) {
  const searchParams = new URLSearchParams();

  if (params.date) {
    searchParams.set("date", params.date);
  }
  if (params.search) {
    searchParams.set("search", params.search);
  }
  if (params.courseCode) {
    searchParams.set("courseCode", params.courseCode);
  }

  const query = searchParams.toString();
  return apiRequest(`/attendance/export${query ? `?${query}` : ""}`);
}
