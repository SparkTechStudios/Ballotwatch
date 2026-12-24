import { seatedCongress } from '../../shared/censusVintage.js'

// 535 seats and six delegates, less a few empty ones. A shorter list is still
// being filled: Congress.gov can take a day or more after January 3.
const COMPLETE = 500

/**
 * Everyone who sits in Congress, page by page, from the newest Congress whose
 * list is complete. Each Congress has its own address at Congress.gov, so no
 * cache on the way can mix two of them, and `congress` says for certain which
 * district lines these members were elected on.
 */
export async function openMemberList(api, limit) {
  const open = async (congress) => {
    const page = async (offset) =>
      (await api.get(`/member/congress/${congress}`, { params: { limit, offset, currentMember: true } })).data
    return { congress, page, first: await page(0) }
  }
  const sitting = seatedCongress()
  const list = await open(sitting)
  return sitting > 119 && !(list.first.pagination?.count >= COMPLETE) ? open(sitting - 1) : list
}
