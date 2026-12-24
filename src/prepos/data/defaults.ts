import type { AppState, Subject, StudyWindow } from '../types';

const days = [0, 1, 2, 3, 4, 5, 6];

export const starterWindows: StudyWindow[] = [
  { id: 'window-morning', start: '07:00', end: '09:00', label: 'Morning focus', days },
  { id: 'window-evening', start: '18:00', end: '21:30', label: 'Evening study', days },
];

export const starterSubjects: Subject[] = [
  { id: 'math', name: 'Mathematics', color: '#4f70e8', confidence: 5, priority: 3, weeklyTargetMinutes: 300, chapters: [
    { id: 'math-1', title: 'Chapter 1', status: 'learning', confidence: 4, estimatedMinutes: 90 },
    { id: 'math-2', title: 'Chapter 2', status: 'not-started', confidence: 3, estimatedMinutes: 120 },
  ] },
  { id: 'physical-science', name: 'Physical Science', color: '#0e9d83', confidence: 5, priority: 3, weeklyTargetMinutes: 240, chapters: [
    { id: 'ps-1', title: 'Chapter 1', status: 'learning', confidence: 4, estimatedMinutes: 90 },
    { id: 'ps-2', title: 'Chapter 2', status: 'not-started', confidence: 3, estimatedMinutes: 90 },
  ] },
  { id: 'life-science', name: 'Life Science', color: '#d49b39', confidence: 4, priority: 3, weeklyTargetMinutes: 210, chapters: [
    { id: 'ls-1', title: 'Chapter 1', status: 'learning', confidence: 3, estimatedMinutes: 75 },
    { id: 'ls-2', title: 'Chapter 2', status: 'not-started', confidence: 3, estimatedMinutes: 90 },
  ] },
  { id: 'history', name: 'History', color: '#9a70d6', confidence: 2, priority: 5, weeklyTargetMinutes: 240, chapters: [
    { id: 'history-1', title: 'Chapter 1', status: 'revision-due', confidence: 2, estimatedMinutes: 60 },
    { id: 'history-2', title: 'Chapter 2', status: 'not-started', confidence: 2, estimatedMinutes: 90 },
  ] },
  { id: 'geography', name: 'Geography', color: '#e17b64', confidence: 3, priority: 3, weeklyTargetMinutes: 180, chapters: [
    { id: 'geo-1', title: 'Chapter 1', status: 'not-started', confidence: 3, estimatedMinutes: 75 },
  ] },
  { id: 'english', name: 'English', color: '#5e9bbf', confidence: 3, priority: 3, weeklyTargetMinutes: 180, chapters: [
    { id: 'english-1', title: 'Literature', status: 'learning', confidence: 3, estimatedMinutes: 60 },
    { id: 'english-2', title: 'Grammar', status: 'not-started', confidence: 3, estimatedMinutes: 60 },
  ] },
  { id: 'bengali', name: 'Bengali', color: '#c26b94', confidence: 4, priority: 2, weeklyTargetMinutes: 150, chapters: [
    { id: 'bengali-1', title: 'সাহিত্য', status: 'learning', confidence: 4, estimatedMinutes: 60 },
  ] },
];

export const initialState: AppState = {
  profile: {
    studentName: 'Student', board: 'WBBSE', className: 'Class 10', examDate: '2027-03-02', language: 'Mixed',
    focusMinutes: 40, breakMinutes: 10, studyWindows: starterWindows, reminderEnabled: false, reminderTime: '19:00',
  },
  subjects: starterSubjects,
  tasks: [],
  logs: [],
  revisionEvents: [],
  chat: [],
  quizzes: [],
  attempts: [],
  proLibrary: { notes: [], flashcardSets: [], quizSets: [] },
  legacyImport: {},
  onboardingComplete: false,
  busyBlocks: [],
  examEvents: [],
};