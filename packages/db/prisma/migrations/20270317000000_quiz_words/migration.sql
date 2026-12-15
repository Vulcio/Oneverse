-- Word cloud answers and words kept off the screens (issue #713).
ALTER TABLE "QuizAnswer" ADD COLUMN "words" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "QuizAnswer" ADD COLUMN "hiddenWords" TEXT[] DEFAULT ARRAY[]::TEXT[];
