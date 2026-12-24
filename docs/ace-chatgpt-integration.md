# ACE Task Board × ChatGPT — Plan de integración

ChatGPT es el asistente; ACE es su tablero de trabajo. No se mete "otro chatbot" dentro de ACE.

Dos fases que comparten el mismo núcleo:

| Fase | Qué es | Quién la dispara |
|---|---|---|
| **1. Organizador automático** | Lee los correos de la Universidad Latina de Panamá y mantiene ACE al día: crea tareas, ajusta fechas y marca como completadas las que entregaste en Moodle | Un timer de systemd en tu PC, cada 10 min |
| **2. Conector MCP** | ChatGPT puede leer y modificar ACE desde una conversación ("Añade Programación Modular como prioridad alta para el martes a las 12") | Tú, hablando con ChatGPT |

Ninguna de las dos usa una API de OpenAI pagada por uso: la fase 1 usa **Codex CLI con tu sesión de ChatGPT** (igual que Astra Daily Brief) y la fase 2 usa ChatGPT directamente.

---

## Estado (2026-10-18)

| Parte | Estado |
|---|---|
| Núcleo `lib/ace-ops/` (acciones validadas + almacenes local/Supabase) | ✅ hecho |
| Lector de correos de Moodle `lib/sorter/moodle.ts` | ✅ hecho, probado con 21 correos reales (sin nombres) |
| Planificador `lib/sorter/plan.ts` (crear, completar al entregar, vencidas, canceladas, comentarios) | ✅ hecho, 14 pruebas (`npm run test:sorter`) |
| Paso con IA (Codex con tu sesión de ChatGPT, esquema JSON fijo) | ✅ probado: descarta anuncios e invitaciones de Teams |
| Datos locales compartidos (`.ace-local/db.json`: el tablero y el organizador ven lo mismo) | ✅ hecho |
| Lectura de Gmail (`lib/sorter/gmail.ts`, `scripts/gmail-login.ts`) | ✅ conectado; app de Google "ACE Sorter" en producción (sin verificar: la sesión no caduca), política en https://ace-task-board.vercel.app/privacy |
| Migración `supabase/migrations/20261016000000_ace_ops.sql` | ✅ aplicada en producción (18 oct) |
| Timer `systemd/ace-sorter.{service,timer}` | ✅ instalado, cada 10 min, escribe en **producción** (`--prod`) |
| Fase 2: conector MCP para ChatGPT | ⬜ siguiente |

### Cómo usarlo hoy

```sh
npm run test:sorter                                                        # pruebas
npm run sorter -- --fixtures lib/sorter/fixtures/moodle-2026-10.json --dry  # simulación con correos reales
npm run sorter -- --fixtures lib/sorter/fixtures/moodle-2026-10.json        # escribe en los datos locales → mira /
```

### Para conectarlo a tu Gmail (una vez)
1. Google Cloud → proyecto nuevo → activar **Gmail API** → pantalla de consentimiento "Externa", con tu correo como usuario de prueba.
2. Credenciales → ID de cliente OAuth → **App de escritorio** → descargar el JSON a `~/.config/ace-sorter/client_secret.json`.
3. `npm run gmail:login` (abre el navegador; permiso **solo lectura**).
4. `npm run sorter -- --gmail --dry` y revisamos juntos la salida.

### Para producción (cuando lo decidamos)
1. Aplicar la migración en Supabase (solo añade columnas y tablas).
2. `~/.config/ace-sorter/env` con `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (permisos 600; nunca en el repo).
3. Añadir `--prod` al `ExecStart` del servicio e instalar el timer:
   `cp systemd/ace-sorter.* ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable --now ace-sorter.timer`

**Decisiones tomadas al implementarlo:**
- Las tareas **canceladas** se marcan completadas con la nota "Cancelada en Moodle", porque no hay columna de archivo.
- No se crean tareas de **cursos que no están en tu horario actual**, como los del cuatrimestre pasado.
- Si la entrega no coincide con ninguna tarea, o coincide con varias, **no se marca nada** y queda un aviso.

## Núcleo compartido: `lib/ace-ops/`

Las acciones sobre ACE se escriben una sola vez, como funciones de servidor, y las usan el organizador y el MCP:

| Función | Hace |
|---|---|
| `listTasks({ status?, from?, to?, subject? })` | Lista tareas (pendientes, de esta semana, por materia…) |
| `createTask({ title, priority, due_date?, due_time?, subject?, external_id?, source? })` | Crea una tarea; si ya existe una con el mismo `external_id`, la actualiza en vez de duplicarla |
| `updateTask(id, cambios)` | Cambia título, fecha, hora, materia o prioridad |
| `completeTask(id)` | La marca como completada |
| `deleteTask(id)` | La borra |
| `setPriority(id, priority)` | Cambia la prioridad (y la posición al final de la columna) |
| `listSubjects()` | Materias y sus colores |

Cada función valida sus entradas (fechas ISO, prioridad `high | medium | low`, longitud del título) antes de tocar la base de datos. Escriben con el cliente de Supabase **del lado del servidor**; Supabase Realtime avisa a la web, así que ACE se actualiza solo en todos los dispositivos.

### Cambios en la base de datos

```sql
alter table tasks
  add column external_id text unique,   -- p. ej. "moodle:FIS-014A:taller potencial electrico"
  add column source text not null default 'manual',  -- 'manual' | 'pdf' | 'moodle' | 'email' | 'chatgpt'
  add column status_note text;          -- p. ej. "Vencida en Moodle", "Cancelada por el profesor"

create table ingested_emails (
  gmail_id    text primary key,
  received_at timestamptz not null,
  kind        text not null,            -- 'due' | 'submitted' | 'overdue' | 'cancelled' | 'ai' | 'ignored'
  task_id     uuid references tasks(id) on delete set null,
  summary     text,
  processed_at timestamptz not null default now()
);
```

`ingested_emails` evita procesar dos veces el mismo correo y sirve de bitácora ("¿por qué apareció esta tarea?").

### Seguridad

- La clave `service_role` de Supabase vive **solo** en el servidor (tu PC para la fase 1, variables de entorno de Vercel para la fase 2). Nunca lleva prefijo `NEXT_PUBLIC_` ni llega al navegador o al conector.
- Ni el conector ni el organizador usan la clave pública (anon) para escribir; todo pasa por `lib/ace-ops/`, que solo expone las acciones de la tabla de arriba. No hay SQL libre ni acceso general a la base.
- Gmail se conecta con el permiso **`gmail.readonly`**: puede leer, no enviar, borrar ni etiquetar.
- La URL de exportación del calendario de Moodle lleva un `authtoken` privado. Si se usa, va en `.env.local`, nunca en el repo.
- Más adelante conviene endurecer el RLS de Supabase (hoy es permisivo porque la app no tiene login).

---

## Fase 1 — Organizador automático (estilo Astra)

### Flujo

```
systemd timer (cada 10 min, Persistent=true)
  └─ scripts/sorter.ts
       1. Gmail API (gmail.readonly): from:ulatina.edu.pa newer_than:14d
       2. Salta los correos que ya están en ingested_emails
       3. Reglas fijas para los correos de Moodle (sin IA)
       4. Lo dudoso → Codex CLI (sesión de ChatGPT) → JSON → se valida
       5. Aplica los cambios con lib/ace-ops → ACE se actualiza en tiempo real
       6. Una notificación de escritorio con el resumen ("2 tareas nuevas, 1 completada")
```

### Filtro: solo la Universidad Latina

La búsqueda a Gmail ya va restringida a `from:ulatina.edu.pa`, así que nada más entra al sistema. Dentro de eso:

| Remitente / asunto | Tipo | Acción |
|---|---|---|
| `no_reply@` · `Vence el <fecha>: <TAREA>` | `due` | Crear o actualizar la tarea con fecha y hora exactas; materia por el código de curso |
| `no_reply@` · `Usted ha realizado su entrega en la tarea <TAREA>` | `submitted` | **Marcar como completada** (el auto-check) |
| `no_reply@` · `Vencida: <TAREA>` | `overdue` | Prioridad alta + nota "Vencida en Moodle" (si no está completada) |
| `calendar-notification@google.com` · `Evento cancelado: Vencimiento de <TAREA>` | `cancelled` | Archivar con nota "Cancelada" (nunca borrar sola) |
| `no_reply@` · `Resumen del foro`, facturas (`webposonline.com`), notas de débito | `ignored` | Nada |
| `no_reply@` · `<PROFESOR> ha hecho un comentario en la tarea…` | `ignored` (o aviso) | Nada en el tablero; opcionalmente una notificación |
| Correos directos de profesores (`*@ulatina.edu.pa`), `Mensaje nuevo de (<PROFESOR>)` | `ai` | Codex decide si hay una tarea real, su fecha y prioridad |

> Los avisos de Google Calendar (`Nuevo evento: Vencimiento de…`) vienen de la suscripción al calendario de Moodle. Sirven como segunda fuente para crear tareas antes del correo "vence pronto". Alternativa más directa: leer el feed iCal de Moodle (ver "Mejoras").

### Emparejar el nombre de la entrega con la tarea

Los nombres de Moodle traen dobles espacios, mayúsculas y nada de tildes (`TALLER  POTENCIAL ELECTRICO`, `DISENE UN PROGRAMA…`). Se normalizan:

1. Minúsculas, sin tildes (`NFD` + quitar diacríticos), espacios colapsados, sin puntuación.
2. Código de curso del correo (`UDH-B1-001-FIS-014A-26-03-G2` → `FIS-014A`), resuelto a materia con la tabla `courses` (columna `code`) que ya existe en ACE.
3. `external_id = "moodle:" + código + ":" + nombre_normalizado`.

Al llegar un correo de entrega:

- Si hay una tarea con ese `external_id` → completarla.
- Si no, buscar entre las pendientes de esa materia una con el mismo nombre normalizado (para las tareas que creaste a mano) → completarla y guardarle el `external_id`.
- Si hay más de una coincidencia o ninguna → **no tocar nada**: anotarlo en `ingested_emails` y avisar. Mejor no marcar que marcar la equivocada.

### La parte con IA (Codex)

Solo para los correos `ai`, igual que en Astra:

- `scripts/sorter.ts` arma un prompt (`docs/sorter-prompt.md`) con el texto del correo, las materias y las tareas pendientes.
- Ejecuta `codex exec --sandbox read-only --ephemeral --output-last-message <archivo>` y le pide **solo** JSON:

```json
{ "is_task": true, "title": "Taller 4 — desarrollar a mano y subir PDF",
  "subject": "Circuitos Eléctricos I", "due_date": "2026-10-20", "due_time": "23:59",
  "priority": "high", "reason": "El profesor pide entregar el taller el martes" }
```

- El script valida el JSON (esquema, fecha real, materia existente). Si no es válido o `is_task` es falso → se ignora. Codex nunca escribe en la base de datos; solo propone.

**Prioridad automática** (cuando no la decide Codex): vence en ≤ 2 días → alta; ≤ 7 días → media; más → baja. Se recalcula en cada corrida para las tareas de origen `moodle` que no hayas movido a mano.

### Archivos

```
scripts/sorter.ts               # el organizador (Gmail → reglas → Codex → ace-ops)
scripts/sorter-rules.ts         # parseo de asuntos de Moodle + normalización de nombres
scripts/gmail.ts                # OAuth de Google y lectura de correos
docs/sorter-prompt.md           # prompt de Codex para los correos dudosos
systemd/ace-sorter.service
systemd/ace-sorter.timer        # OnCalendar=*:0/10, Persistent=true
supabase/migrations/…_sorter.sql
```

`scripts/sorter.ts --dry` imprime lo que haría sin escribir nada, para probar.

### Puesta en marcha (una sola vez)

1. Google Cloud (gratis): crear proyecto → activar Gmail API → credenciales OAuth "Desktop app" → descargar `client_secret.json`.
2. `node scripts/gmail.ts --login` abre el navegador, autorizas `gmail.readonly` y se guarda el token en `~/.config/ace-sorter/`.
3. `codex login` (ya lo tienes por Astra).
4. Copiar los archivos de `systemd/` a `~/.config/systemd/user/` y `systemctl --user enable --now ace-sorter.timer`.

### Límites

- Como Astra: corre solo con la PC encendida y la sesión abierta. Al volver, se pone al día (`Persistent=true` + busca los últimos 14 días).
- Si Moodle cambia el texto de sus correos, las reglas fallan "en silencio" → el script avisa cuando un correo de `no_reply@` no encaja en ningún patrón conocido.

### Mejoras posteriores

- Leer el feed iCal de Moodle directamente: todas las fechas de entrega, aunque no llegue correo.
- Una pestaña "Bandeja" en ACE con lo que el organizador hizo hoy y un botón para deshacer.
- Moverlo a un cron en Vercel para que no dependa de la PC (necesita guardar el token de Gmail en el servidor).

---

## Fase 2 — Conector MCP para ChatGPT

### Qué permite

> "Añade Programación Modular como prioridad alta para el martes a las 12."
> "Muéstrame qué tareas tengo pendientes esta semana."
> "Marca Potencial Eléctrico como completado."
> "Reorganiza mis tareas según urgencia."

### Cómo

- Un servidor MCP remoto dentro de la misma app de Next.js en Vercel: `app/api/mcp/route.ts` (transporte HTTP "streamable"), con el SDK `@modelcontextprotocol/sdk`.
- Herramientas = las funciones de `lib/ace-ops/`: `list_tasks`, `create_task`, `update_task`, `complete_task`, `delete_task`, `set_priority`, `list_subjects`. Cada una con su esquema de entrada y descripción en español.
- `delete_task` y los cambios masivos ("reorganiza todo") devuelven primero una vista previa y piden confirmación (`confirm: true`) antes de aplicar.
- En ChatGPT: Ajustes → Conectores → modo desarrollador → agregar la URL `https://<tu-ace>.vercel.app/api/mcp`.

### Autenticación

ChatGPT conecta servidores MCP remotos por **OAuth**. Opciones, de más simple a más completa:

1. **OAuth mínimo propio**: endpoints `/.well-known/oauth-authorization-server`, `/authorize` (una página con una contraseña que solo tú sabes) y `/token`. Emite tokens de larga duración guardados con hash en Supabase. Suficiente para una app de un solo usuario.
2. **Supabase Auth como proveedor OAuth**, si en algún momento ACE tiene login.

Sin token válido, el endpoint responde 401. Toda acción queda registrada en una tabla `mcp_audit` (quién, qué herramienta, cuándo, resultado).

### "Revisa mis correos y añade lo nuevo"

ChatGPT ya tiene su propio conector de Gmail: puede leer los correos y llamar a `create_task` / `complete_task` de ACE en la misma conversación. Es la versión "a demanda" del organizador; la fase 1 sigue siendo la que lo hace sola en segundo plano.

### Bonus

El mismo MCP se puede registrar en Codex (`codex mcp add`) y en Claude Code, así que cualquier asistente usa las mismas herramientas seguras.

---

## Orden de trabajo

1. Migración de base de datos + `lib/ace-ops/` con pruebas.
2. `scripts/sorter-rules.ts` probado con los asuntos reales de Moodle (los de octubre de 2026).
3. Lector de Gmail + `sorter.ts --dry`; revisar la salida juntos.
4. Codex para los correos dudosos.
5. Timer de systemd; una semana en uso real.
6. Fase 2: `app/api/mcp` + OAuth mínimo + conectarlo en ChatGPT.
