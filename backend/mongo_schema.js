db = db.getSiblingDB("attendance_system");

db.createCollection("accounts");
db.createCollection("courses");
db.createCollection("users");
db.createCollection("attendance");

db.accounts.createIndex({ email: 1 }, { unique: true });
db.courses.createIndex({ ownerId: 1, courseCode: 1 }, { unique: true });
db.users.createIndex({ ownerId: 1, courseCode: 1, name: 1 }, { unique: true });
db.attendance.createIndex({ ownerId: 1, courseCode: 1, name: 1, date: 1 }, { unique: true });
db.attendance.createIndex({ date: 1 });

/*
accounts
{
  fullName: "Teacher Name",
  email: "teacher@example.com",
  password: "string",
  role: "teacher",
  createdAt: ISODate("2026-04-14T13:30:00.000Z")
}

courses
{
  ownerId: "teacher-id",
  ownerEmail: "teacher@example.com",
  courseCode: "CS101",
  courseName: "Data Structures",
  createdAt: ISODate("2026-04-14T13:30:00.000Z")
}

users
{
  ownerId: "teacher-id",
  ownerEmail: "teacher@example.com",
  courseCode: "CS101",
  courseName: "Data Structures",
  name: "string",
  embedding: [0.1, 0.2, 0.3],
  detectionProbability: 0.99,
  createdAt: ISODate("2026-04-07T13:30:00.000Z")
}

attendance
{
  ownerId: "teacher-id",
  ownerEmail: "teacher@example.com",
  courseCode: "CS101",
  courseName: "Data Structures",
  name: "string",
  date: "YYYY-MM-DD",
  time: "HH:MM",
  confidence: 0.92,
  status: "Present"
}
*/
