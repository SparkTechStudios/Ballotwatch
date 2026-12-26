// Value: protects=what a vote in the Senate was about; fails_when=a field with a tag of its own, a vote on many nominations or a sign such as &amp; is lost;
//   why_new=the question of 173 votes on amendments was empty; seam=the text of the Senate's list
import { describe, expect, it } from 'vitest'
import { senateField, senateVotes } from '../../shared/senateVoteList.js'

// Copied from vote_menu_119_2.xml on December 26, 2026, and the vote on many nominations from vote_menu_119_1.xml.
const list = `<?xml version="1.0" encoding="UTF-8"?><vote_summary>
  <congress>119</congress>
  <session>2</session>
  <congress_year>2026</congress_year>
  <votes>
    <vote>
      <vote_number>00264</vote_number>
      <vote_date>16-Nov</vote_date>
      <issue>H.R. 2347</issue>
      <question>On the Cloture Motion <measure>S.Amdt. 6883</measure></question>
      <result>Agreed to</result>
      <vote_tally><yeas>70</yeas><nays>27</nays></vote_tally>
      <title>Motion to Invoke Cloture: Capito Amdt. No. 6883
; In the nature of a substitute.</title>
    </vote>
    <vote>
      <vote_number>00251</vote_number>
      <vote_date>29-Sep</vote_date>
      <issue>S.J.Res. 197</issue>
      <question>On the Motion to Proceed </question>
      <result>Rejected</result>
      <title>Disapproval of a rule by the Centers for Medicare &amp; Medicaid Services, &quot;the rule&quot; &#8212;&#x2014; and &unknown;</title>
    </vote>
    <vote>
      <vote_number>00655</vote_number>
      <vote_date>18-Dec</vote_date>
      <en_bloc>
        <matter><issue>PN416-9</issue><question>On the Nomination</question><result>Confirmed</result></matter>
        <matter><issue>PN141-12</issue><question>On the Nomination</question><result>Confirmed</result></matter>
      </en_bloc>
      <vote_tally><yeas>53</yeas><nays>43</nays></vote_tally>
      <title>Confirmation: En Bloc Nominations as Provided for Under the Provisions of S. Res. 532</title>
    </vote>
  </votes>
</vote_summary>`

describe('the Senate’s list of votes', () => {
  it('is read whole: tags inside a field, many nominations at once, signs', () => {
    expect(senateVotes(list)).toEqual([
      { number: '00264', date: '16-Nov', issue: 'H.R. 2347', question: 'On the Cloture Motion S.Amdt. 6883', result: 'Agreed to', title: 'Motion to Invoke Cloture: Capito Amdt. No. 6883; In the nature of a substitute.' },
      { number: '00251', date: '29-Sep', issue: 'S.J.Res. 197', question: 'On the Motion to Proceed', result: 'Rejected', title: 'Disapproval of a rule by the Centers for Medicare & Medicaid Services, "the rule" —— and &unknown;' },
      { number: '00655', date: '18-Dec', issue: '', question: 'On the Nomination', result: 'Confirmed', title: 'Confirmation: En Bloc Nominations as Provided for Under the Provisions of S. Res. 532' },
    ])
    expect([senateField(list, 'congress'), senateField(list, 'session'), senateField(list, 'nothing')]).toEqual(['119', '2', ''])
    expect(senateVotes('<html>Down for maintenance</html>')).toEqual([])
  })
})
