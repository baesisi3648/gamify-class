ALTER TABLE LabQuizzes ADD COLUMN convertedMax REAL NOT NULL DEFAULT 0;
ALTER TABLE LabQuizAttempts ADD COLUMN retakeCount INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS LabQuizAttemptHistory (
  id TEXT PRIMARY KEY,
  attemptId TEXT NOT NULL,
  quizId TEXT NOT NULL,
  groupId TEXT NOT NULL,
  studentId TEXT NOT NULL,
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  UNIQUE(attemptId, version)
);
CREATE INDEX IF NOT EXISTS lab_quiz_attempt_history_quiz ON LabQuizAttemptHistory(groupId, quizId, studentId);
