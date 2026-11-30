import { createContext, useContext } from 'react';

/**
 * What every "Quiz me" button and quiz panel needs: { course, notesPages, quizzes,
 * saveQuiz(topicId, entry|null), open: { topicId, where } | null, setOpen }.
 * `quizzes[topicId]` = { pasted?, createdAt?, grounded?, pages?, task?, questions?, dropped?, answers? }.
 */
export const QuizContext = createContext(null);
export const useQuiz = () => useContext(QuizContext);
