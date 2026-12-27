// supabase-js keeps the session and its user under `sb-<project>-auth-token`.
// What is stored may have ended since: only AuthContext knows who is signed in.
// The script in index.html looks the same way before the first paint.
export function storedUser() {
  try {
    const key = Object.keys(window.localStorage).find((name) => /^sb-.+-auth-token$/.test(name))
    const user = JSON.parse(window.localStorage.getItem(key))?.user
    return user?.id ? user : null
  } catch {
    return null
  }
}
