"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Chess } from "chess.js";
import Board from "@/components/Board";
import { Bubble, Chips, ErrorState, PageTitle, Progress } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { applyLegalMove, validateLegalFen } from "@/lib/chess/rules";
import { COURSES, LESSONS, LESSON_DEMOS, LESSON_TASKS, type Lesson } from "@/lib/chess/lessons";
import { getJson, postJson } from "@/lib/api-client";
import { play } from "@/lib/sound";

function Lessons() {
  const router = useRouter();
  const id = useSearchParams().get("lesson");
  const lesson = LESSONS.find((l) => l.id === id);
  const [level, setLevel] = useState("All");
  const [done, setDone] = useState<Set<string>>(new Set());
  const [progressError, setProgressError] = useState("");
  const [progressLoaded, setProgressLoaded] = useState(false);

  const loadProgress = useCallback(() => {
    getJson<{ progress: { kind: string; itemId: string; completed: boolean }[] }>("/api/progress")
      .then((r) => {
        setDone(new Set(r.progress.filter((p) => p.kind === "lesson" && p.completed).map((p) => p.itemId)));
        setProgressError("");
      })
      .catch((e) => setProgressError(e instanceof Error ? e.message : "Could not load lesson progress."))
      .finally(() => setProgressLoaded(true));
  }, []);

  useEffect(() => loadProgress(), [loadProgress]);

  if (lesson) {
    const next = LESSONS[LESSONS.indexOf(lesson) + 1];
    return (
      <LessonView
        key={lesson.id}
        lesson={lesson}
        onBack={() => router.push("/lessons")}
        onNext={next ? () => router.push(`/lessons?lesson=${next.id}`) : undefined}
        onDone={() => setDone((d) => new Set(d).add(lesson.id))}
      />
    );
  }
  return (
    <div className="space-y-4">
      <PageTitle title="Lessons" sub={progressError ? "Lesson progress is unavailable." : progressLoaded ? `${done.size} of ${LESSONS.length} completed` : "Loading lesson progress…"} />
      {progressError && <ErrorState message={progressError} onRetry={loadProgress} />}
      <Chips label="Lesson level" value={level} onChange={setLevel} options={["All", "Beginner", "Elementary", "Intermediate", "Advanced", "Expert"].map((l) => [l, l] as const)} />
      {COURSES.map((course) => {
        const lessons = course.lessons.map((id) => LESSONS.find((l) => l.id === id)!).filter((l) => level === "All" || l.level === level);
        const complete = course.lessons.filter((id) => done.has(id)).length;
        return lessons.length > 0 && (
          <section key={course.title} className="space-y-2">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div><h2 className="text-lg font-extrabold">{course.title}</h2><p className="text-sm text-muted">{course.description}</p></div>
              <div className="w-48"><p className="text-xs text-muted text-right mb-1">{complete}/{course.lessons.length} complete</p><Progress value={complete} max={course.lessons.length} label={course.title} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {lessons.map((l) => (
                <button key={l.id} onClick={() => router.push(`/lessons?lesson=${l.id}`)} className="card p-3 flex gap-3 text-left">
                  <div className="w-24 shrink-0 pointer-events-none"><Board silent fen={l.exampleFen} /></div>
                  <div>
                    <p className="text-xs font-bold text-gold">{l.level} {done.has(l.id) && "· ✓ Done"}</p>
                    <p className="font-extrabold text-sm">{l.title}</p>
                    <p className="text-xs text-muted mt-1">{l.minutes} min · {l.topic}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Demo({ demo }: { demo: (typeof LESSON_DEMOS)[string] }) {
  const [step, setStep] = useState(0);
  const chess = new Chess(demo.fen);
  let last: { from: string; to: string } | null = null;
  for (const san of demo.moves.slice(0, step)) last = chess.move(san);
  return (
    <section className="panel p-4">
      <h2 className="font-extrabold">Demonstration</h2>
      <p className="text-sm text-muted">{demo.note}</p>
      <div className="max-w-sm mx-auto mt-3"><Board fen={chess.fen()} lastMove={last} /></div>
      <p className="text-center text-sm font-bold mt-2 min-h-5" aria-live="polite">{demo.moves.slice(0, step).join(" ")}</p>
      <div className="flex justify-center gap-2 mt-2">
        <button type="button" aria-label="Restart demonstration" className="btn btn-gray" disabled={!step} onClick={() => setStep(0)}>↺</button>
        <button type="button" className="btn btn-gray" disabled={!step} onClick={() => setStep(step - 1)}>◀ Back</button>
        <button className="btn btn-gold" disabled={step >= demo.moves.length} onClick={() => setStep(step + 1)}>Next move ▶</button>
      </div>
    </section>
  );
}

function LessonView({ lesson, onBack, onNext, onDone }: { lesson: Lesson; onBack: () => void; onNext?: () => void; onDone: () => void }) {
  const toast = useToast();
  const task = LESSON_TASKS[lesson.id];
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [taskFen, setTaskFen] = useState<{ fen: string; from: string; to: string } | null>(null);
  const [taskState, setTaskState] = useState<"open" | "solved" | "wrong">(task ? "open" : "solved");
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const correct = lesson.quiz.filter((q, i) => answers[i] === q.answer).length;
  const passed = submitted && correct === lesson.quiz.length && taskState === "solved";

  useEffect(() => {
    return () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!passed) return;
    onDone();
    postJson("/api/progress", { kind: "lesson", itemId: lesson.id, completed: true, logTraining: true, minutes: lesson.minutes }).catch((e) =>
      toast(e instanceof Error ? `Lesson passed locally, but progress could not be saved: ${e.message}` : "Lesson passed locally, but progress could not be saved.", "error"),
    );
  }, [passed]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMove = (from: string, to: string, promotion?: string) => {
    if (!task || taskState !== "open") return;
    const check = validateLegalFen(task.fen);
    if (!check.ok) return;
    const made = applyLegalMove(check.chess, `${from}${to}${promotion ?? ""}`);
    if (!made) return;
    setTaskFen({ fen: check.chess.fen(), from, to });
    if (task.answers.includes(made.san)) {
      setTaskState("solved");
      play("win");
    } else {
      setTaskState("wrong");
      play("wrong");
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => { setTaskFen(null); setTaskState("open"); }, 900);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <button className="text-sm font-bold text-gold" onClick={onBack}>← All lessons</button>
      <PageTitle title={lesson.title} sub={`${lesson.level} · ${lesson.summary}`} />
      {lesson.sections.map((s) => (
        <section key={s.heading} className="panel p-5">
          <h2 className="font-extrabold">{s.heading}</h2>
          {s.paragraphs.map((p) => <p key={p} className="mt-2 leading-relaxed text-sm">{p}</p>)}
        </section>
      ))}
      {LESSON_DEMOS[lesson.id] && <Demo demo={LESSON_DEMOS[lesson.id]} />}
      <section className="panel p-4">
        <div className="max-w-sm mx-auto"><Board fen={lesson.exampleFen} /></div>
        <p className="text-sm text-muted text-center mt-2">{lesson.exampleCaption}</p>
      </section>
      {task && (
        <section className="panel p-4">
          <h2 className="font-extrabold">Your turn: {task.prompt}</h2>
          <div className="max-w-md mx-auto mt-3">
            <Board fen={taskFen?.fen ?? task.fen} lastMove={taskFen} orientation={task.fen.split(" ")[1] as "w" | "b"} movable={taskState === "open" ? "both" : null} onMove={onMove} />
          </div>
          <Bubble tone={taskState === "solved" ? "success" : taskState === "wrong" ? "danger" : "light"} live className="text-center font-bold mt-2">
            {taskState === "solved" ? "✓ Correct!" : taskState === "wrong" ? "Not that one. Try again." : "Make the move on the board."}
          </Bubble>
        </section>
      )}
      <section className="panel p-5">
        <h2 className="font-extrabold">Key points</h2>
        <ul className="list-disc pl-5 mt-2 text-sm space-y-1">{lesson.keyPoints.map((k) => <li key={k}>{k}</li>)}</ul>
        <h2 className="font-extrabold mt-5">Quiz</h2>
        {lesson.quiz.map((q, qi) => (
          <div key={q.question} className="mt-3" role="radiogroup" aria-label={q.question}>
            <p className="text-sm font-bold">{q.question}</p>
            {q.options.map((o, oi) => (
              <button type="button" role="radio" aria-checked={answers[qi] === oi} key={o} disabled={submitted} onClick={() => setAnswers({ ...answers, [qi]: oi })} className={`block w-full text-left rounded-md px-3 py-2 mt-1.5 text-sm border-2 bg-panel2 ${submitted && oi === q.answer ? "border-gold" : submitted && answers[qi] === oi ? "border-danger" : answers[qi] === oi ? "border-gold" : "border-transparent"}`}>{o}</button>
            ))}
            {submitted && <p className="text-sm text-muted mt-1">{q.explanation}</p>}
          </div>
        ))}
        <div className="flex flex-wrap gap-2 mt-4 items-center">
          {!submitted ? (
            <button className="btn btn-gold" disabled={Object.keys(answers).length < lesson.quiz.length} onClick={() => setSubmitted(true)}>Check answers</button>
          ) : (
            <>
              <b>{correct}/{lesson.quiz.length} correct {passed ? "· Lesson complete 🎉" : taskState !== "solved" ? "· Solve the board exercise to finish" : ""}</b>
              {correct < lesson.quiz.length && <button className="btn btn-gray" onClick={() => { setSubmitted(false); setAnswers({}); }}>Try again</button>}
              {onNext && <button className="btn btn-gold" onClick={onNext}>Next lesson →</button>}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

export default function LessonsPage() {
  return (
    <Suspense>
      <Lessons />
    </Suspense>
  );
}
