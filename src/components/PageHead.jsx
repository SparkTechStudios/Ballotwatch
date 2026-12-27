import { usePlatform } from '../utils/usePlatform'

/**
 * The head of a page. A visitor gets the sky (Sky.css); on the platform the
 * same page opens on white with its title at the top left, like every other
 * page there (Platform.css). Member, bill and vote pages keep the sky in both,
 * as their cover, and do not use this.
 */
export default function PageHead({ as: Tag = 'section', className = 'ip-hero', children }) {
  return <Tag className={`${className} ${usePlatform() ? 'plain-head' : 'sky'}`}>{children}</Tag>
}
