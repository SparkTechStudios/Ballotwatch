/**
 * onPaste for a ZIP code field. The field keeps five characters: of a pasted
 * address that is the house number, and another place can have it as its ZIP
 * code. So only a ZIP code goes in, also one with four more digits. Anything
 * else leaves the field empty.
 */
export function pasteZip(event, set) {
  const text = event.clipboardData.getData('text')
  if (/^\d*$/.test(text)) return
  event.preventDefault()
  set(/^\s*(\d{5})(-\d{4})?\s*$/.exec(text)?.[1] ?? '')
}
