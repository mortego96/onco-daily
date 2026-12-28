// Genera un caso clínico nuevo para la pestaña Consulta y lo añade a data/casos.json.
// No depende de los artículos del día: solo puede citar los estudios de data/referencias.json.
// Uso: node src/buildCaso.js   (necesita GEMINI_API_KEY)
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validaCaso, TUMORES, ESQUEMAS } from "./validaCaso.js";

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const lee = async (f) => JSON.parse(await fs.readFile(path.join(DATA, f), "utf8"));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Usa el mismo modelo que las tarjetas diarias, si lo encuentra en config.js.
let model = process.env.GEMINI_MODEL;
if (!model) try { const c = await import("./config.js"); model = (c.settings ?? c.default?.settings ?? c.default)?.model; } catch {}
model ||= "gemini-2.5-flash";

async function gemini(prompt, temperature) {
  let r;
  // Si Gemini está saturado, espera y repite sin gastar un intento.
  for (let i = 0; ; i++) {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature, responseMimeType: "application/json" } }),
    signal: AbortSignal.timeout(180000),
    });
    if (![429, 500, 502, 503, 504].includes(r.status) || i >= 5) break;
    console.log(`  Gemini saturado (${r.status}); se repite en ${30 * (i + 1)} s`);
    await espera(30000 * (i + 1));
  }
  if (!r.ok) throw new Error(`Gemini respondió ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const t = (await r.json()).candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  return JSON.parse(t.replace(/^```(?:json)?|```$/g, "").trim());
}

const pide = (tum, id, refs, previos, fallos, borrador) => `Eres oncólogo médico experto en tumores hepatobiliopancreáticos y neuroendocrinos digestivos. Escribe en español de España un caso clínico interactivo para formar a oncólogos adjuntos.

Tumor: ${tum}. El paciente es ficticio. Elige una situación clínica distinta de estas, que ya existen:
${previos.map((x) => "- " + x).join("\n")}

Reglas:
- De 3 a 5 decisiones encadenadas en el tiempo. Mezcla decisiones oncológicas con otras de manejo real: toxicidad, complicaciones, fragilidad, comorbilidad, comunicación.
- Cada decisión tiene 3 o 4 opciones. Una sola es la mejor (v=3). Las otras son 2 (aceptable), 1 (discutible) o 0 (riesgo evitable). Al menos una es 1 o 0. Los distractores deben ser plausibles.
- El enunciado incluye los datos que justifican la respuesta. No des pistas en la longitud de las opciones.
- Las opciones de una decisión suelen llevar a la misma decisión siguiente, para que el caso termine siempre.
- Solo puedes citar estudios de la lista de abajo, por su clave, en "ev". Si una afirmación no está respaldada por ellos, preséntala como práctica clínica general y deja "ev" vacío.
- En "f" solo puedes escribir cifras de resultados que aparezcan literalmente en los estudios que cita esa opción. No inventes cifras, dosis ni grados de recomendación.
- Si el paciente no habría entrado en el ensayo citado, dilo en "f".
- Nivel de adjunto experto: evita la pregunta de manual (primera línea estándar en un paciente sin matices). Busca un conflicto real: dos opciones defendibles, una comorbilidad que cambia el plan, un dato que contradice al resto o un paciente que no habría entrado en el ensayo.
- Coherencia: cada situación debe ser cierta venga de la opción que venga. Si una respuesta cambia lo que ocurre después, haz que "go" lleve a otra decisión o a otro cierre, o escribe en la situación siguiente cómo se resolvió (por ejemplo, "el comité pidió entonces el estudio germinal, que muestra...").
- En los textos llama a los estudios por su nombre publicado (PRODIGE 4, POLO), nunca por la clave. La clave solo va en "ev".
- Decimales con coma. Escribe TC, no TAC.
- Frases cortas y directas, sin adornos.
- Longitud máxima en caracteres: quien 40, motivo 90, ea 400, ap 300, hoIni 300, h 70, p 600, l 160, f 500, x 300. En "labs", como mucho 7 datos, con nombre y valor de menos de 30.
- Al menos una decisión debe citar un estudio.

Estudios que puedes citar (clave: contenido):
${Object.entries(refs).map(([k, v]) => `${k}: ${v}`).join("\n")}

Devuelve solo un JSON con esta forma:
{"id":"${id}","tum":"${tum}","quien":"A. B., 67 años, varón","motivo":"titular del caso, de 10 a 80 caracteres","ea":"motivo de consulta","ap":"antecedentes","hoIni":"diagnóstico y estadio al empezar","labs":{"Bilirrubina total":"0,8 mg/dL"},"ecog":1,"esquema":"uno de: ${Object.keys(ESQUEMAS).join(" | ")}","ini":"uno","n":{"uno":{"t":"d","h":"título breve","p":"situación y pregunta","in":{"d":0,"ho":"hito para la historia, opcional"},"o":[{"l":"opción","v":3,"f":"por qué","x":"qué ocurre después","d":30,"ho":"hito","ev":["clave"],"go":"dos"}]},"fin":{"t":"f","p":"idea que hay que llevarse"}}}
"d" son los días que transcurren.${fallos.length && borrador ? `\n\nEste es tu borrador anterior. Devuélvelo entero, corrigiendo solo lo que se indica:\n${JSON.stringify(borrador)}\n\nCorrige:\n${fallos.map((x) => "- " + x).join("\n")}` : ""}`;

const revisa = (c, refs) => `Eres un oncólogo revisor muy exigente. Revisa este caso docente. Escala: v=3 de elección, 2 aceptable, 1 discutible (peor, sin riesgo grave), 0 riesgo evitable. Rechaza el caso si alguna opción con v=3 no es la mejor conducta actual, si una opción con v=0 o v=1 sería en realidad correcta, si la situación de una decisión no es cierta para alguna de las opciones que llevan a ella, si hay un riesgo para el paciente que el texto pasa por alto, o si se atribuye a un estudio algo que no dice. No lo rechaces por dudar entre 0 y 1, ni por estilo. En cada problema, di qué opción es y cómo corregirla.
Estudios: ${JSON.stringify(Object.fromEntries([...new Set(Object.values(c.n).flatMap((q) => (q.o || []).flatMap((o) => o.ev || [])))].map((k) => [k, refs[k]])))}
Caso: ${JSON.stringify(c)}
Devuelve solo JSON: {"aceptar":true o false,"problemas":["..."]}`;

async function main() {
  if (!process.env.GEMINI_API_KEY) throw new Error("Falta GEMINI_API_KEY");
  const refsTodas = await lee("referencias.json");
  let datos; try { datos = await lee("casos.json"); } catch (e) { if (e.code !== "ENOENT") throw e; datos = { casos: [] }; }
  // Rota entre tumores: toca el que lleva menos casos generados.
  const cuenta = (t) => datos.casos.filter((c) => c.tum === t).length;
  const tum = [...TUMORES].sort((a, b) => cuenta(a) - cuenta(b))[0];
  const refs = Object.fromEntries(Object.entries(refsTodas.estudios).filter(([, v]) => v.tum === tum).map(([k, v]) => [k, v.texto]));
  const previos = [...refsTodas.casosBase, ...datos.casos.map((c) => c.motivo)];
  const hoy = new Date().toISOString().slice(0, 10);
  let id = "g-" + hoy; for (let i = 2; datos.casos.some((c) => c.id === id); i++) id = `g-${hoy}-${i}`;
  let fallos = [], borrador = null;
  for (let intento = 1; intento <= 8; intento++) {
    // Si tras cuatro correcciones no sale, empieza con un caso distinto.
    if (intento === 5) { fallos = []; borrador = null; }
    console.log(`Intento ${intento}: ${tum}`);
    try {
      const c = await gemini(pide(tum, id, refs, previos, fallos, borrador), borrador ? 0.3 : 0.8);
      Object.assign(c, { id, tum, creado: hoy });
      borrador = c;
      fallos = validaCaso(c, refs);
      // Claves internas en el texto: "prode4" en vez de "PRODIGE 4".
      const prosa = JSON.stringify(c, (k, v) => (k === "ev" || k === "go" || k === "ini" ? undefined : v));
      for (const k of Object.keys(refs)) if (/\d|^[a-z]{5,}$/.test(k) && new RegExp(`(?<![\\p{L}\\d-])${k}(?![\\p{L}\\d-])`, "u").test(prosa)) fallos.push(`el texto usa la clave "${k}"; escribe el nombre del estudio: ${refs[k].split(". ")[0]}`);
      if (/\d\.\d{1,2}(?!\d)/.test(prosa)) fallos.push("hay decimales con punto; usa coma");
      if (!fallos.length) {
        await espera(15000);
        const r = await gemini(revisa(c, refs), 0.1);
        if (r.aceptar === true) {
          datos.casos.push(c); datos.actualizado = new Date().toISOString();
          await fs.writeFile(path.join(DATA, "casos.json"), JSON.stringify(datos, null, 1));
          console.log(`Caso añadido: ${c.motivo}`); return;
        }
        fallos = (Array.isArray(r.problemas) ? r.problemas : ["el revisor lo rechazó"]).slice(0, 8).map(String);
      }
    } catch (e) { console.log("  " + e.message); }
    console.log(fallos.map((x) => "  - " + x).join("\n"));
    await espera(20000);
  }
  throw new Error("Ningún borrador superó los filtros. No se ha añadido ningún caso.");
}
main().catch((e) => { console.error(e.message); process.exit(1); });
