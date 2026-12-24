# ACE — Pendientes

Modo local: los datos viven en `.ace-local/db.json` (no toca producción).

## ChatGPT leyendo tus correos (organizador automático)

Ya funciona en local con 21 correos reales anonimizados (14 pruebas pasan). Falta para usarlo con tu correo de verdad:

1. [x] **Conectar Gmail (solo lectura).** Hecho el 18 oct 2026. Crear un cliente OAuth en Google Cloud (tipo "Escritorio"), descargar `client_secret.json`, ponerlo en `~/.config/ace-sorter/` y correr:
   ```bash
   npm run gmail:login
   npm run sorter -- --gmail --dry     # ver qué haría, sin escribir
   npm run sorter -- --gmail --ai      # en serio (ChatGPT solo para los ambiguos)
   ```
2. [x] **Aplicar la migración en Supabase de producción:** `supabase/migrations/20261016000000_ace_ops.sql` (columnas nuevas de tareas, `ingested_emails`, `mcp_audit`, RLS). No está aplicada.
3. [x] **Instalar el temporizador** (instalado el 18 oct 2026; escribe en producción) (cada 10 min): copiar `systemd/ace-sorter.service` y `.timer` a `~/.config/systemd/user/` y `systemctl --user enable --now ace-sorter.timer`.
4. [x] **Llaves del servidor para producción:** `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` solo en el entorno del sorter, nunca en el navegador. Luego `npm run sorter -- --gmail --prod`.
5. [ ] **Fase 2, el conector MCP**, para hablar con ACE desde la app de ChatGPT. Está diseñado y la capa del servidor (`lib/ace-ops`) ya existe; el conector no está construido.
6. [ ] **Registro del panel Correo en producción.** En prod el navegador no puede leer `ingested_emails` (RLS); hace falta un endpoint del servidor que lo exponga.

Detalle completo: `docs/ace-chatgpt-integration.md`, sección "Estado".

## Antes de subir a producción

- [ ] Revisar y hacer commit.
- [ ] `npm run build` limpio.
