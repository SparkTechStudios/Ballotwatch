/**
 * onPaste for a field that takes five digits. A pasted address begins with a
 * house number, which can have five digits too, and the field would keep just
 * those. Its ZIP code stands at the end; without one the field is left empty.
 */
export function pasteZip(event, set = (zip) => { event.currentTarget.value = zip }) {
  const text = event.clipboardData.getData('text')
  if (/^\d*$/.test(text)) return
  event.preventDefault()
  set(/\b(\d{5})(-\d{4})?[\s.,]*(U\.?S\.?A?\.?|United States( of America)?)?\s*$/i.exec(text)?.[1] ?? '')
}
