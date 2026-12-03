/**
 * Email alerts. Currently one kind: a station someone bookmarked was reported offline.
 * Each user gets at most one alert per station per day, and can turn alerts off on /account.
 * Runs after the report response is sent (next/server `after`), so reporting stays fast.
 */
import { esc, layout, mailEnabled, sendMail } from './mail';
import { dbBookmarkersOf, dbClaimAlert, dbUserContact } from './store';

const DAY = 86_400_000;

function siteUrl(): string {
  return (process.env.SITE_URL ?? 'https://ampatlas.live').replace(/\/+$/, '');
}

export async function alertStationOffline(stationId: string, reporterUserId: string | null): Promise<number> {
  if (!mailEnabled()) return 0;
  const watchers = (await dbBookmarkersOf(stationId)) ?? [];
  const since = new Date(Date.now() - DAY).toISOString();
  let sent = 0;
  for (const w of watchers) {
    if (w.userId === reporterUserId) continue; // don't alert people about their own report
    try {
      const who = await dbUserContact(w.userId);
      if (!who?.alerts) continue;
      if (!(await dbClaimAlert(w.userId, stationId, 'offline', since))) continue;
      const site = siteUrl();
      const name = w.name || 'A station you saved';
      await sendMail({
        to: who.email,
        subject: `${name} was reported offline`,
        text:
          `Hi ${who.name},\n\nSomeone just reported "${name}" as offline on AmpAtlas.\n` +
          `You may want to plan another charger. Open the map: ${site}/\n\n` +
          `You get this because you bookmarked this station. Turn alerts off: ${site}/account`,
        html: layout(
          `${name} was reported offline`,
          `<p style="font-size:14px;line-height:1.5;margin:0 0 16px">Hi ${esc(who.name)}, someone just reported <b>${esc(name)}</b> as offline on AmpAtlas. You may want to plan another charger.</p>
<a href="${site}/" style="display:inline-block;background:#09090B;color:#FAFAFA;text-decoration:none;border-radius:999px;padding:10px 18px;font-size:14px">Open the map</a>`,
          `You get this because you bookmarked this station. <a href="${site}/account" style="color:#71717a">Turn off email alerts</a>.`,
        ),
      });
      sent++;
    } catch (e) {
      console.error(`[alerts] offline alert for ${stationId} to ${w.userId} failed:`, (e as Error).message);
    }
  }
  return sent;
}
