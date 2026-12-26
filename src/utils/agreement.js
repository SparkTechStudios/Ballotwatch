import { supabase } from '../lib/supabase'

// Google makes an account before its owner has seen our terms. Until they
// agree, that account counts as signed out here (AuthContext.jsx), and the page
// Google returns to (AuthCallback.jsx) shows the terms. The agreement is kept
// with the account, so it holds on every device and after a closed tab. An
// email account is made only after its owner agreed (Auth.jsx).
export const needsAgreement = (user) => user?.app_metadata?.provider === 'google' && !user.user_metadata?.agreed_to_terms

export async function recordAgreement() {
  const { error } = await supabase.auth.updateUser({ data: { agreed_to_terms: new Date().toISOString() } })
  if (error) throw error
}

/** Deletes the account Google made for somebody who does not agree, and signs out here either way. */
export async function declineAgreement() {
  const { error } = await supabase.functions.invoke('delete-account').catch((failed) => ({ error: failed }))
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  if (error) throw error
}
