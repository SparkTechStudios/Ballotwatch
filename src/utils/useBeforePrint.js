import { useEffect } from 'react'
import { flushSync } from 'react-dom'

// Paper has no "Show all" button, so a shortened list opens before it prints.
export function useBeforePrint(open) {
  useEffect(() => {
    const onPrint = () => flushSync(open)
    window.addEventListener('beforeprint', onPrint)
    return () => window.removeEventListener('beforeprint', onPrint)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
