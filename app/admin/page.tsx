import Link from "next/link";
import { AdminShell } from "@/components/admin/admin-shell";
import { hasAdminAccess } from "@/server/services/admin-access";
import {
  analyticsPeriod,
  getAdminAnalytics,
  type funnelRows,
} from "@/server/services/admin-analytics";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string; user?: string }>;
}) {
  if (!(await hasAdminAccess()))
    return (
      <AdminShell>
        <></>
      </AdminShell>
    );
  const params = await searchParams;
  const days = analyticsPeriod(params.days);
  const userId =
    params.user && params.user.length <= 128 ? params.user : undefined;
  const data = await getAdminAnalytics(days, userId);
  const link = (period: number, user?: string) =>
    `/admin?${new URLSearchParams({ days: String(period), ...(user ? { user } : {}) })}`;
  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-foreground text-3xl font-black">Analytics</h1>
        <nav aria-label="Analytics period" className="flex gap-2">
          {[7, 30, 90].map((period) => (
            <Link
              key={period}
              href={link(period, userId)}
              aria-current={days === period ? "page" : undefined}
              className={`rounded-full border px-3 py-2 text-sm font-bold ${days === period ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}
            >
              {period} days
            </Link>
          ))}
        </nav>
      </div>
      <p className="text-muted-foreground text-sm">
        Share clicks are the primary sharing metric. Visits are browser sessions
        with a 30-minute inactivity timeout. Visitors are browser identities,
        not verified people. Tracking starts when this feature is deployed;
        internal admin activity is excluded.
      </p>
      {userId ? (
        <p className="text-sm">
          Showing activity recorded while signed in as{" "}
          {data.people.find((person) => person.userId === userId)?.name ??
            userId}
          .{" "}
          <Link href={link(days)} className="underline">
            Show everyone
          </Link>
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {data.cards.map((card) => (
          <div
            key={card.label}
            className="border-border bg-card rounded-lg border p-4"
          >
            <p className="text-muted-foreground text-sm font-bold">
              {card.label}
            </p>
            <p className="mt-2 text-3xl font-black">
              {card.count.toLocaleString()}
            </p>
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Funnel
          title="Listening and sharing"
          rows={data.engagement}
          explanation="Unique sessions that reached each step in order. Sharing without first playing is counted in totals, but excluded from this funnel."
        />
        <Funnel
          title="Starting creation"
          rows={data.entry}
          explanation="Unique sessions progressing from the Create button to the authenticated editor. Direct editor visits are excluded. A gap here can include sign-in abandonment."
        />
        <Funnel
          title="Creating a Wavv"
          rows={data.creation}
          explanation="Unique creation attempts that reached each step in order. Missing events and unfinished attempts can look like drop-off; this is not a diagnosis."
        />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {data.failures.map((item) => (
          <div
            key={item.label}
            className="border-border bg-card rounded-lg border p-4"
          >
            <p className="text-muted-foreground text-sm">{item.label}</p>
            <p className="mt-1 text-xl font-bold">{item.count}</p>
          </div>
        ))}
      </div>
      <section className="grid gap-3">
        <h2 className="text-xl font-black">Media requests by referrer</h2>
        <p className="text-muted-foreground text-sm">
          Secondary metric across all users. Successful audio GET requests with
          an external referrer, plus requests with an unknown source. Our domain
          and admin requests are excluded. Range requests, bots and downloads
          can increase counts; cached playback and forwarded files may generate
          none. These are requests, not recipient listens. Showing the top 21
          sources.
        </p>
        <Table headings={["Source", "Requests"]}>
          {data.mediaRequests.map((row) => (
            <tr key={`${row.source}-${row.host ?? "unknown"}`}>
              <td>
                {row.source === "unknown"
                  ? "Unknown (no usable referrer)"
                  : row.host}
              </td>
              <td>{Number(row.requests)}</td>
            </tr>
          ))}
        </Table>
      </section>
      <section className="grid gap-3">
        <h2 className="text-xl font-black">Submission outcomes</h2>
        <p className="text-muted-foreground text-sm">
          Current server status of submissions created in this period, including
          submissions made before tracking began. Pending work is not
          automatically a drop-off.
        </p>
        <div className="flex flex-wrap gap-3">
          {data.uploads.length ? (
            data.uploads.map((row) => (
              <div
                key={`${row.status}-${row.type}`}
                className="border-border bg-card rounded-lg border p-4"
              >
                <p className="text-sm">
                  {row.type === "FILE_UPLOAD" ? "Files" : "Links"} ·{" "}
                  {row.status.toLowerCase().replaceAll("_", " ")}
                </p>
                <p className="text-xl font-bold">{Number(row.count)}</p>
              </div>
            ))
          ) : (
            <p>No submissions in this period.</p>
          )}
        </div>
      </section>
      <section className="grid gap-3">
        <h2 className="text-xl font-black">Shares by user</h2>
        <p className="text-muted-foreground text-sm">
          Signed-in activity is attributed to the account. Anonymous shares are
          grouped together. A browser handoff is not proof of delivery or a
          recipient listen.
        </p>
        <Table headings={["User", "Clicks", "Handoffs", "Canceled", "Errors"]}>
          {data.people.map((person) => (
            <tr key={person.userId ?? "anonymous"}>
              <td>
                {person.userId ? (
                  <Link className="underline" href={link(days, person.userId)}>
                    {person.name}{" "}
                    <span className="text-muted-foreground text-xs">
                      {person.userId.slice(-6)}
                    </span>
                  </Link>
                ) : (
                  person.name
                )}
              </td>
              <td>{Number(person.clicks)}</td>
              <td>{Number(person.handoffs)}</td>
              <td>{Number(person.canceled)}</td>
              <td>{Number(person.failed)}</td>
            </tr>
          ))}
        </Table>
      </section>
      <section className="grid gap-3">
        <h2 className="text-xl font-black">Most shared sounds</h2>
        <Table headings={["Sound", "Clicks", "Handoffs"]}>
          {data.sounds.map((sound, index) => (
            <tr key={sound.wavvId ?? index}>
              <td>
                {sound.slug ? (
                  <Link href={`/wavvs/${sound.slug}`} className="underline">
                    {sound.title}
                  </Link>
                ) : (
                  sound.title
                )}
              </td>
              <td>{Number(sound.clicks)}</td>
              <td>{Number(sound.handoffs)}</td>
            </tr>
          ))}
        </Table>
      </section>
      <section className="grid gap-3">
        <h2 className="text-xl font-black">Recent share activity</h2>
        <Table headings={["Time (UTC)", "User", "Sound", "Event"]}>
          {data.shares.map((event) => (
            <tr key={event.id}>
              <td className="whitespace-nowrap">
                {event.createdAt.toISOString().slice(0, 16).replace("T", " ")}
              </td>
              <td>
                {event.user ? (
                  <Link className="underline" href={link(days, event.user.id)}>
                    {event.user.name}
                  </Link>
                ) : (
                  "Anonymous"
                )}
              </td>
              <td>{event.wavv?.title ?? "Deleted Wavv"}</td>
              <td>{event.name.replace("share_", "").replaceAll("_", " ")}</td>
            </tr>
          ))}
        </Table>
      </section>
    </AdminShell>
  );
}
function Funnel({
  title,
  rows,
  explanation,
}: {
  title: string;
  rows: ReturnType<typeof funnelRows>;
  explanation: string;
}) {
  const maximum = rows[0]?.count ?? 0;
  return (
    <section className="border-border bg-card grid content-start gap-3 rounded-lg border p-5">
      <h2 className="text-xl font-black">{title}</h2>
      <p className="text-muted-foreground text-sm">{explanation}</p>
      <ol className="grid gap-4">
        {rows.map((row) => (
          <li key={row.label}>
            <div className="flex justify-between gap-3 text-sm">
              <span>{row.label}</span>
              <strong>{row.count}</strong>
            </div>
            <div
              className="bg-muted mt-2 h-2 overflow-hidden rounded-full"
              aria-hidden="true"
            >
              <div
                className="bg-primary h-full"
                style={{
                  width: `${maximum ? (row.count / maximum) * 100 : 0}%`,
                }}
              />
            </div>
            {row.dropOff !== null ? (
              <p className="text-muted-foreground mt-1 text-xs">
                {row.dropOff} did not reach this step
                {row.conversion !== null
                  ? ` · ${row.conversion}% continued`
                  : ""}
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
function Table({
  headings,
  children,
}: {
  headings: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="border-border overflow-x-auto rounded-lg border">
      <table className="bg-card w-full text-left text-sm">
        <thead className="bg-muted">
          <tr>
            {headings.map((heading) => (
              <th key={heading} scope="col" className="p-3">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_tr]:border-border [&_td]:max-w-xs [&_td]:p-3 [&_td]:break-words [&_tr]:border-t">
          {children}
        </tbody>
      </table>
      {Array.isArray(children) && !children.length ? (
        <p className="p-4 text-sm">No recorded activity in this period.</p>
      ) : null}
    </div>
  );
}
