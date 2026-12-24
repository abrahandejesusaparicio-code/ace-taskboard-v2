// What the made-up teachers of the sample term ask for, and what the made-up student handed in.

import type { Gradebook, GradeItem } from "../grades/types.ts";
import type { Assignment, Rules, Submission } from "../moodle/assignments.ts";
import type { RemoteFile } from "../moodle/files.ts";
import { HandInError, type Plan, type Step } from "../moodle/handIn.ts";
import { SITE } from "../sorter/moodleSource.ts";

const DAY = 86_400_000;
const KB = 1024;
const MB = 1024 * KB;

interface Script {
  text?: string;
  files?: [name: string, bytes: number][];
  rules?: Partial<Rules>;
  /** What the student uploaded. By default one PDF once it is handed in. */
  own?: [name: string, bytes: number][];
  comment?: string;
  draft?: boolean;
  /** Handed in this many days before (or, negative, after) its date. */
  early?: number;
}

const SCRIPTS: Record<string, Script> = {
  "Taller 3: Integración por partes": {
    text: `<p>Resuelve estas integrales <strong>mostrando todo el procedimiento</strong>. Puedes hacerlo a mano y escanear las hojas, siempre que se lean bien.</p>
      <ol><li>∫ x · e<sup>2x</sup> dx</li><li>∫ x<sup>2</sup> · cos(x) dx</li><li>∫ ln(x) dx</li><li>∫ e<sup>x</sup> · sen(x) dx</li></ol>
      <h4>Cómo se califica</h4>
      <table><tr><th>Parte</th><th>Puntos</th></tr><tr><td>Procedimiento</td><td>70</td></tr><tr><td>Resultado</td><td>20</td></tr><tr><td>Orden</td><td>10</td></tr></table>
      <p>Si te trabas, repasa el <a href="https://example.com/integracion-por-partes">ejemplo de clase</a>.</p>`,
    files: [["Guía del taller 3.pdf", 412 * KB], ["Formulario de integrales.docx", 88 * KB]],
    rules: { files: { max: 5, bytes: 20 * MB, types: [".pdf"] } },
  },
  "Reporte 3: Interferencia": {
    text: "<p>Reporte de la práctica de doble rendija. Incluye la gráfica de intensidad y el cálculo de la separación entre franjas con su incertidumbre.</p>",
    files: [["Guía de laboratorio 3.pdf", 1.3 * MB]],
    own: [["Reporte 3 - Interferencia.pdf", 2.1 * MB]],
    early: 1,
  },
  "Reporte 4: Polarización": {
    text: "<p>Usa la plantilla y no pases de seis páginas. El reporte lleva:</p><ul><li>Objetivo y montaje, con una foto.</li><li>Tabla de medidas cada 10°.</li><li>Comparación con la ley de Malus: I = I<sub>0</sub> · cos<sup>2</sup>(θ).</li><li>Conclusiones propias.</li></ul>",
    files: [["Plantilla de reporte.docx", 64 * KB], ["Datos de la práctica.xlsx", 31 * KB]],
    rules: { files: { max: 2, bytes: 20 * MB, types: [".pdf", ".docx"] } },
  },
  "Reporte 2: Difracción": { own: [["Reporte 2.pdf", 12 * KB]], comment: "<p>El archivo está en blanco. Pasa por mi oficina antes del próximo laboratorio.</p>" },
  "Tarea 4: Intervalos de confianza": { text: "<p>Con los datos adjuntos, calcula los intervalos al 90 %, 95 % y 99 % y explica en un párrafo qué cambia entre ellos.</p>", files: [["Datos de la encuesta.csv", 9 * KB]] },
  "Proyecto: Encuesta estudiantil": {
    text: "<p>Trabajo final del curso: diseñen una encuesta, apliquen al menos 40 y presenten los resultados.</p><p>Se entrega en dos pasos: primero se guarda y, cuando esté completo, se envía.</p>",
    files: [["Rúbrica del proyecto.pdf", 156 * KB]],
    rules: { drafts: true, statement: "<p>Este trabajo es mío, salvo donde indico lo contrario.</p>" },
    own: [["Avance del proyecto.docx", 740 * KB]],
    draft: true,
  },
  "Práctica 4: Archivos": { own: [["practica4.zip", 38 * KB]], comment: "<p>Muy buen manejo de excepciones.</p>" },
  "Lámina 4": { own: [["Lámina 4.pdf", 3.4 * MB]], comment: "<p>Mejoraste mucho las cotas. Cuida el grosor de las líneas ocultas.</p>" },
  "Ensayo: Responsabilidad social": { own: [["Ensayo.docx", 52 * KB]], early: -1, comment: "<p>Buenas fuentes. Llegó un día tarde.</p>" },
  "Examen final": { text: "<p>Cubre todo el curso. El enunciado se publica ese mismo día y se entrega aquí en una sola hoja escaneada.</p>", rules: { files: { max: 1, bytes: 20 * MB, types: [".pdf"] } } },
};

const PLAIN = "<p>Sigue lo que vimos en clase y entrega un solo archivo en PDF.</p>";
const COMMENTS: Record<string, string> = {
  "Reporte 3: Interferencia": "<p>Muy buen análisis de las incertidumbres.</p>",
  "Foro 3: Probabilidad": "<p>Buen aporte y buena respuesta a tus compañeros.</p>",
};

const list = (files: [string, number][] = [], at: number): RemoteFile[] => files.map(([name, bytes]) => ({ name, folder: "/", url: `${SITE}/webservice/pluginfile.php/0/demo/${encodeURIComponent(name)}`, bytes: Math.round(bytes), type: null, at }));

export function demoAssignment(book: Gradebook, item: GradeItem, now: number): Assignment {
  const s = SCRIPTS[item.name] ?? {};
  const handed = item.submitted === true;
  const dueAt = item.dueAt ?? (item.gradedAt ? item.gradedAt - 3 * DAY : null);
  const changedAt = handed || s.draft ? Math.min(now - DAY, (dueAt ?? now) - (s.early ?? 0.4) * DAY) : null;
  const submission: Submission = {
    status: handed ? "submitted" : s.draft ? "draft" : "new",
    files: handed || s.draft ? list(s.own ?? [[`${item.name.split(":")[0]}.pdf`, 860 * KB]], changedAt!) : [],
    text: null, changedAt, attempt: 1, editable: item.score == null && !(dueAt != null && dueAt < now && handed), locked: false,
    graded: item.score != null, grade: item.score == null ? null : `${item.score.toFixed(2)} / 100.00`, gradedAt: item.gradedAt,
    comment: item.score == null ? null : (s.comment ?? COMMENTS[item.name] ?? null), returned: [], extendedTo: null, readAt: now,
  };
  return {
    id: item.cmid!, cmid: item.cmid!, courseId: book.courseId, title: item.name, url: "", instructions: s.text ?? PLAIN,
    files: list(s.files, (dueAt ?? now) - 14 * DAY), embedded: [], opensAt: item.opensAt, dueAt, closesAt: item.closesAt, online: true,
    rules: { files: { max: 1, bytes: 20 * MB, types: [] }, text: false, other: [], statement: null, drafts: false, team: false, minutes: null, attempts: null, ...s.rules },
    submission, readAt: now,
  };
}

export const demoAssignments = (books: Gradebook[], now: number): Assignment[] => books.flatMap((b) => b.items.filter((i) => i.module === "assign").map((i) => demoAssignment(b, i, now)));

/** Handing in with the sample data: the same steps, and nothing goes anywhere. */
export async function demoHandIn(a: Assignment, plan: Plan, told: (s: Step) => void, stopped: () => boolean): Promise<Assignment> {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  told({ at: "looking" });
  await wait(500);
  const now = Date.now();
  const files = [...plan.keep, ...plan.add.map((f): RemoteFile => ({ name: f.name, folder: "/", url: "", bytes: f.bytes, type: "", at: now }))];
  if (plan.add.length || plan.keep.length !== a.submission!.files.length) {
    for (const [i, f] of files.entries()) {
      for (let n = 0; n < 8; n++) {
        if (stopped()) throw new HandInError("stopped");
        told({ at: "uploading", name: f.name, nth: i + 1, of: files.length, part: (i + n / 8) / files.length });
        await wait(90);
      }
    }
    told({ at: "saving" });
    await wait(500);
  }
  const send = plan.send || !a.rules.drafts;
  if (a.rules.drafts && send) {
    told({ at: "sending" });
    await wait(500);
  }
  told({ at: "checking" });
  await wait(400);
  return { ...a, readAt: now, submission: { ...a.submission!, status: send ? "submitted" : "draft", editable: !(a.rules.drafts && send), files, changedAt: now, readAt: now } };
}
