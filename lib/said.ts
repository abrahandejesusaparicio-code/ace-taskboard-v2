// What the native side says when something goes wrong (src-tauri/src), in English. It speaks
// Spanish, the app's first language. "{}" stands for the part that changes.

const ENGLISH: [string, string][] = [
  ["No se pudo conectar a Moodle", "Moodle couldn't be reached"],
  ["No se pudo conectar a Moodle ({}).", "Moodle couldn't be reached ({})."],
  ["La sesión de Moodle caducó: vuelve a conectar Moodle.", "The Moodle session expired: connect Moodle again."],
  ["Moodle no está conectado.", "Moodle isn't connected."],
  ["No se pudo iniciar sesión.", "Signing in didn't work."],
  ["Respuesta inválida de Moodle: {}", "Moodle's answer can't be read: {}"],
  ["Moodle respondió algo inesperado.", "Moodle answered something unexpected."],
  ["Función de Moodle no permitida: {}", "This Moodle function isn't allowed: {}"],
  ["Llamada a Moodle mal formada.", "That request to Moodle is malformed."],
  // files
  ["No queda espacio en el disco.", "There is no room left on the disk."],
  ["Se detuvo.", "It was stopped."],
  ["No hay permiso para escribir en esa carpeta.", "Writing in that folder isn't allowed."],
  ["No se pudo escribir en el disco ({}).", "Writing to the disk didn't work ({})."],
  ["Ese archivo no está en Moodle.", "That file isn't on Moodle."],
  ["La imagen es demasiado grande.", "The picture is too big."],
  ["Eso no es una imagen.", "That isn't a picture."],
  ["El archivo no llegó completo ({}).", "The file didn't arrive whole ({})."],
  ["Moodle ya no tiene ese archivo.", "Moodle doesn't have that file any more."],
  ["Moodle no dio el archivo: {}", "Moodle didn't give the file: {}"],
  ["Moodle no te deja ver ese archivo.", "Moodle doesn't let you see that file."],
  ["Moodle no dio el archivo (respuesta {}).", "Moodle didn't give the file (answer {})."],
  ["Moodle respondió con una página en lugar del archivo.", "Moodle answered with a page instead of the file."],
  ["Ese tipo de archivo no se puede abrir desde aquí.", "That kind of file can't be opened from here."],
  ["Ese tipo de archivo solo se puede guardar.", "That kind of file can only be saved."],
  ["Ese enlace no es una página web.", "That link isn't a web page."],
  ["Este sistema no muestra avisos.", "This system doesn't show notifications."],
  // folders
  ["La carpeta del cuatrimestre no está.", "The term's folder isn't there."],
  ["Esa carpeta ya no está donde estaba.", "That folder isn't where it was."],
  ["Falta LibreOffice para hacer los PDF.", "LibreOffice is missing, and it makes the PDFs."],
  ["Elige una carpeta solo para esto, por ejemplo «Universidad/Primer cuatrimestre».", "Choose a folder just for this, for example “University/First term”."],
  ["«{}» es un enlace a otro lugar, así que no se usa.", "“{}” is a link to somewhere else, so it isn't used."],
  ["Ese archivo ya no está en la carpeta.", "That file isn't in the folder any more."],
  ["Hay demasiadas carpetas con ese nombre.", "There are too many folders with that name."],
  ["Hay demasiados archivos con ese nombre.", "There are too many files with that name."],
  ["Hay demasiadas versiones de ese archivo.", "There are too many versions of that file."],
  ["El archivo no quedó en su lugar.", "The file didn't end up in its place."],
  ["Tiene contraseña, así que no se puede convertir.", "It has a password, so it can't be converted."],
  ["El archivo está dañado o no es lo que dice su nombre.", "The file is damaged or isn't what its name says."],
  ["Tardó demasiado en convertirse.", "It took too long to convert."],
  ["LibreOffice no pudo convertirlo.", "LibreOffice couldn't convert it."],
  // handing in
  ["No se pudo guardar el archivo en este dispositivo ({}).", "The file couldn't be saved on this device ({})."],
  ["Ese archivo ya no está en este dispositivo.", "That file isn't on this device any more."],
  ["Ese archivo se está guardando todavía. Espera un momento.", "That file is still being saved. Wait a moment."],
  ["Se detuvo la subida.", "The upload was stopped."],
  ["No se pudo leer el archivo ({}).", "The file couldn't be read ({})."],
  ["El archivo no llegó completo a Moodle.", "The file didn't reach Moodle whole."],
  ["Moodle no acepta un archivo tan grande.", "Moodle doesn't take a file that big."],
  ["No queda espacio para ese archivo en tu cuenta de Moodle.", "There is no room left for that file in your Moodle account."],
  ["Moodle no aceptó el archivo: {}", "Moodle didn't take the file: {}"],
  ["Moodle no aceptó el archivo (respuesta {}).", "Moodle didn't take the file (answer {})."],
  // new versions of the app
  ["No se pudo buscar una versión nueva. Revisa tu conexión.", "Looking for a new version didn't work. Check your connection."],
  ["Tu horario se leyó, pero no se pudo guardar en tu tablero. Se intenta otra vez en unos minutos.", "Your timetable was read, but it couldn't be saved on your board. It tries again in a few minutes."],
  ["Esta copia de la app no se actualiza sola.", "This copy of the app doesn't update itself."],
  ["No se encontraron las versiones publicadas.", "The published versions weren't found."],
  ["Esa versión no lleva la firma de esta app, así que no se instala.", "That version isn't signed as this app, so it won't be installed."],
  ["La versión nueva no llegó completa. Inténtalo otra vez.", "The new version didn't arrive whole. Try again."],
  ["No se pudo guardar la versión nueva ({}).", "The new version couldn't be saved ({})."],
  ["No se pudo cambiar el programa en {} ({}).", "The program in {} couldn't be replaced ({})."],
  ["La versión nueva no abre en esta computadora, así que se queda la que tienes.", "The new version doesn't open on this computer, so the one you have stays."],
];

const PATTERNS = ENGLISH.map(([es, en]) => [new RegExp(`^${es.split("{}").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("([^]*?)")}$`), en] as const);

/** The same in English, or the text itself when it comes from somewhere else. */
export function inEnglish(said: string): string {
  for (const [es, en] of PATTERNS) {
    const found = es.exec(said);
    let part = 0;
    if (found) return en.replace(/\{\}/g, () => found[++part] ?? "");
  }
  return said;
}
