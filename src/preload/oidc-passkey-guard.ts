import { webFrame } from 'electron'
import { PASSKEY_GUARD_SCRIPT } from '../main/auth/passkey-guard'

// Runs at document-start in the OIDC sign-in window on macOS and Linux, before any page script
// can check `navigator.credentials` or start a modal passkey ceremony. Exposes no IPC or Node
// APIs to the page.
void webFrame.executeJavaScript(PASSKEY_GUARD_SCRIPT).catch(() => {})
