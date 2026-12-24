// "Continue with Google", through Google Identity Services.
//
// The Terminal 3 enclave issues a one-time nonce; Google bakes it into the ID
// token it returns, so the token can't be replayed into another session. The
// token goes straight to the enclave, which verifies it and resolves the
// account. Veil's servers never see it. Google's script is loaded only when
// the person taps the Google button, never on page load.

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

export const googleEnabled = () => !!CLIENT_ID;

let loading = null;
function loadScript() {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Couldn't reach Google. Check your connection and try again."));
    document.head.append(s);
  });
  return loading;
}

/**
 * Render Google's own sign-in button into `container` and resolve with the
 * ID token once the person picks an account. Google requires its button to
 * be clicked by the person, so this can't be triggered silently.
 */
export async function googleIdToken(nonce, container) {
  await loadScript();
  return new Promise((resolve, reject) => {
    window.google.accounts.id.initialize({
      client_id: CLIENT_ID,
      nonce,
      callback: (res) => (res?.credential ? resolve(res.credential) : reject(new Error("Google sign-in was cancelled."))),
      use_fedcm_for_prompt: true,
      itp_support: true,
    });
    container.innerHTML = "";
    window.google.accounts.id.renderButton(container, {
      type: "standard", theme: "outline", size: "large", shape: "pill", text: "continue_with", width: Math.min(340, container.clientWidth || 320),
    });
  });
}

/** The email inside a Google ID token (the token is not verified here; the enclave does that). */
export function emailInToken(idToken) {
  try {
    const part = idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part)).email ?? "";
  } catch {
    return "";
  }
}
