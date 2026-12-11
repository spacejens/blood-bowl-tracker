import { load } from 'cheerio';

import type { BblPage } from '../source/bbl-page.types';

/**
 * Test-only helper. Do not import from production code.
 *
 * Bounty cards copied from the BBL mirror's `default.asp?p=bo` and
 * `default.asp?p=bo&l=p` pages.
 */
const TOTAL_SPACER =
  '<img src="http://bloodbowlleague.com/gfx/trans.gif" border="0" height="1" width="2">';
const DONATION_SPACER =
  '<img src="http://bloodbowlleague.com/gfx/trans.gif" height="1" width="2" border="0">';
const RETIRED =
  "<img border='0' title='retired' src='gfx/retiredteam.gif' align='absmiddle' style='margin-bottom:-1px'>";

/** Test-only helper. Player 4482's card on the active page, verbatim. */
export const ACTIVE_CARD = `<a name="4482"></a><table cellpadding="0" cellspacing="0" border="0" align="center" style="background-color:#f6f8f8;border:1px solid #808080" width="320">
<tr>
 <td colspan="3" align="center" style="padding-top:10px"><img src="http://bloodbowlleague.com/gfx/wanted.gif" border="0"></td>
</tr>
<tr>
 <td width="10%">&nbsp;</td>
 <td align="center" style="font-size:12px;padding-left:10px;padding-right:10px;background-color:#ffffff;border:1px solid #c0c0c0;cursor:pointer" onclick="self.location.href='default.asp?p=pl&pid=4482';"
onmouseover="style.borderColor='#808080';" onmouseout="style.borderColor='#c0c0c0';"><img border="0" onmousedown="return noright()" src="pics/21/12.jpg"><br><b>&nbsp;Olaf&nbsp;Anundsson&nbsp;<img src='gfx/bounty.gif' align='absmiddle' alt='Bounty' title='Bounty'>&nbsp;</b></span></td>
 <td width="10%">&nbsp;</td>
</tr>
<tr>
 <td colspan="3" align="center" class="small" style="color:#606060">Norse Catchers,<br> <a href='default.asp?p=tm&t=gyt'>Gyttjevrålarna&nbsp;FC</a></td>
</tr>
<tr>
 <td colspan="3" align="center" style="padding:10px">Bounty: <span style="color:#c01010;font-size:14px">&nbsp;<b>70${TOTAL_SPACER}000</b>&nbsp;</span> gp</td>
</tr><tr><td colspan="3" style="padding-bottom:10px"><div style="padding-left:20px">Recorded donations:</div><table align="center" cellspacing="0" cellpadding="1" style="background-color:#f8f8f8;border:1px solid #c0c0c0;border-bottom:0px;width:280px">
<tr>
 <td style="border-bottom:1px solid c0c0c0;font-size:10px">70${DONATION_SPACER}000 from <a href='default.asp?p=tm&t=dri'>Drive-by&nbsp;Kings</a><div style='font-size:10px;color:#404040;margin-left:20px'>&quot;Olaf need a good stomping!&quot;</div></td>
</tr>
</table>
</td></tr>

</table><br>
`;

/** Test-only helper. Player 27's paid card, cut to three donations. */
export const PAID_CARD = `<a name="27"></a><table cellpadding="0" cellspacing="0" border="0" align="center" style="background-color:#f6f8f8;border:1px solid #808080" width="320">
<tr>
 <td width="10%">&nbsp;</td>
 <td align="center" style="font-size:12px;cursor:pointer" onclick="self.location.href='default.asp?p=pl&pid=27';"
onmouseover="style.borderColor='#808080';" onmouseout="style.borderColor='#c0c0c0';"><img border="0" onmousedown="return noright()" src="pics/6/giants_tyra.jpg"><br><b>&nbsp;Tyra&nbsp;<img src='gfx/bounty.gif' align='absmiddle' alt='Bounty' title='Bounty'>&nbsp;<img src='gfx/cross.gif' align='absmiddle' alt='Dead' title='Dead'>&nbsp;</b></span></td>
 <td width="10%">&nbsp;</td>
</tr>
<tr>
 <td colspan="3" align="center" class="small" style="color:#606060">Dwarf Blitzer,<br> <a href='default.asp?p=tm&t=gia'>Giants${RETIRED}</a></td>
</tr>
<tr>
 <td colspan="3" align="center" style="padding:10px">Bounty: <span style="color:#c01010;font-size:14px">&nbsp;<b>250${TOTAL_SPACER}000</b>&nbsp;</span> gp<div style="width:150px;z-index:1;position:absolute;margin-top:-170px;margin-left:70px;padding:0px;cursor:pointer" onclick="self.location.href='default.asp?p=pl&pid=27';"" align="center"><img src="http://bloodbowlleague.com/gfx/dead.png"></div><br><br>Was killed in the match:<br><a href='default.asp?p=m&m=1034'>Frostheart&nbsp;Raptors - Giants</a> <span style='font-size:9px;color:606060'>(Season 11, Vecka 46-47)</span><br>and <a href='default.asp?p=tm&t=fro'>Frostheart&nbsp;Raptors${RETIRED}</a> collected the bounty.</td>
</tr><tr><td colspan="3" style="padding-bottom:10px"><div style="padding-left:20px">Recorded donations:</div><table align="center" cellspacing="0" cellpadding="1" style="background-color:#f8f8f8;border:1px solid #c0c0c0;border-bottom:0px;width:280px">
<tr>
 <td style="border-bottom:1px solid c0c0c0;font-size:10px">50${DONATION_SPACER}000 from <a href='default.asp?p=tm&t=vor'>Vorgash&nbsp;New&nbsp;Order${RETIRED}</a><div style='font-size:10px;color:#404040;margin-left:20px'>&quot;Top CAS infliktur spot is resurved fer ORKS ONLY!&quot;</div></td>
</tr>
<tr>
 <td style="border-bottom:1px solid c0c0c0;font-size:10px">100${DONATION_SPACER}000 from <a href='default.asp?p=tm&t=zhu'>Zhufbar&nbsp;Miners</a><div style='font-size:10px;color:#404040;margin-left:20px'>&quot;Det är dags för Tyra att pensioneras..&quot;</div></td>
</tr>
<tr>
 <td style="border-bottom:1px solid c0c0c0;font-size:10px">100${DONATION_SPACER}000 from <a href='default.asp?p=tm&t=voo'>Voodorcs</a></td>
</tr>
</table>
</td></tr>

</table><br>
`;

/** Test-only helper. Player 42's paid card, whose donation table is empty. */
export const EMPTY_PAID_CARD = `<a name="42"></a><table cellpadding="0" cellspacing="0" border="0" align="center" style="background-color:#f6f8f8;border:1px solid #808080" width="320">
<tr>
 <td width="10%">&nbsp;</td>
 <td align="center" style="font-size:12px;cursor:pointer" onclick="self.location.href='default.asp?p=pl&pid=42';"
onmouseover="style.borderColor='#808080';" onmouseout="style.borderColor='#c0c0c0';"><img border="0" onmousedown="return noright()" src="pics/14/49ers11.jpg"><br><b>&nbsp;Amon&nbsp;</b></span></td>
 <td width="10%">&nbsp;</td>
</tr>
<tr>
 <td colspan="3" align="center" class="small" style="color:#606060">Pestigors,<br> <a href='default.asp?p=tm&t=nur'>Nurgle&nbsp;49'ers${RETIRED}</a></td>
</tr>
<tr>
 <td colspan="3" align="center" style="padding:10px">Bounty: <span style="color:#c01010;font-size:14px">&nbsp;<b>50${TOTAL_SPACER}000</b>&nbsp;</span> gp<div style="width:150px;z-index:1;position:absolute;margin-top:-170px;margin-left:70px;padding:0px;cursor:pointer" onclick="self.location.href='default.asp?p=pl&pid=42';"" align="center"><img src="http://bloodbowlleague.com/gfx/dead.png"></div><br><br>Was killed in the match:<br><a href='default.asp?p=m&m=490'>Wind&nbsp;Of&nbsp;Change - Nurgle&nbsp;49'ers</a> <span style='font-size:9px;color:606060'>(Season 6, Vecka 20-21)</span><br>and <a href='default.asp?p=tm&t=win'>Wind&nbsp;Of&nbsp;Change${RETIRED}</a> collected the bounty.</td>
</tr><tr><td colspan="3" style="padding-bottom:10px"><div style="padding-left:20px">Recorded donations:</div><table align="center" cellspacing="0" cellpadding="1" style="background-color:#f8f8f8;border:1px solid #c0c0c0;border-bottom:0px;width:280px">
</table>
</td></tr>

</table><br>
`;

/**
 * Test-only helper. A bounty page wrapping `cards` the way the mirror does:
 * inside the page's content cell, after the heading and a link to the other
 * bounty page. `paid` selects the paid page (`l=p`).
 */
export function bountyPage(cards: string[], paid = false): BblPage {
  const heading = paid ? 'Paid bounties' : 'Active bounties';
  const html =
    '<html><body><table><tr><td width="100%">' +
    `<h1>${heading}</h1>` +
    '<div align="center">See <a href="default.asp?p=bo&l=p">list of paid bounties</a></div><br>\n' +
    cards.join('\n') +
    '</td></tr></table></body></html>';
  return {
    type: 'bo',
    params: paid ? { l: 'p' } : {},
    load: () => load(html),
  };
}
