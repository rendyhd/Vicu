// Modules the build makes up. The renderer files that import one reference this file, so the web
// host's tsconfig (which reaches the renderer through imports only) sees it too.

/** The installed version's release notes (scripts/release-notes-plugin.ts, docs/releases). */
declare module 'virtual:vicu-release-notes' {
  const notes: {
    /** The version of the build. */
    appVersion: string
    /** The version of the notes ("3.0.2"), or empty when the build found no file. */
    notesVersion: string
    /** True when the notes are the installed version's own file. */
    exact: boolean
    markdown: string
  }
  export default notes
}
