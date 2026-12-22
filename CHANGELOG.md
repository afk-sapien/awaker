# Changelog

## Unreleased

- The container image takes Alpine's patched packages when it is built, on a newer Node 24 base. This
  clears five HIGH vulnerabilities in OpenSSL and BusyBox: CVE-2026-107494, CVE-2026-124709,
  CVE-2026-124747, CVE-2026-140044 and CVE-2026-38754.
- A player's game log names the opponent of every scheduled week, with vs at home and @ away, and says
  BYE for a week off. The season's schedule comes from Sleeper in one small request when a profile
  opens, so it works with ESPN switched off. A week that did not load stays N/A and never reads BYE, a
  finished week without stats is not called upcoming, and past weeks use the team the player was on.
- An AI agent and the owner are told apart on a service with no tokens. Agent tools could not read or
  write there, and a write over HTTP was recorded as the owner's. Now a write that does not come from
  the dashboard counts as an agent's, under the name it gave.
- A correction saved in the dashboard is not lost. The page sends the service only what changed, so
  two browsers and an agent no longer overwrite each other. A change that could not be saved stays on
  the page and is sent again at the next refresh, and a correction tried on the demo stays there.
- A source switched off in site.json is now off for the service too, not only for the page.
- Start and sit says when it cannot tell which games have started, because game status is off or did
  not load. It used to recommend swaps as though none had. The same note is in the agent tools and in
  the scheduled report. During an ESPN outage the service keeps the last schedule it read.
- Ruling a player out for one week costs that week in trades and waivers. It used to leave his whole
  season with no value. Start and sit names a designation the owner set, a bye is named with game
  status off, and a points correction stops at zero.
- News is joined to the right player when ESPN and Sleeper disagree on the id. A refresh that fails
  keeps the headlines already loaded, a roster full of injuries leaves room for headlines, and a
  broken date no longer breaks the page.
- get_snapshot marks a player who is ruled out with ruledOut and gives him no points before kickoff,
  whoever ruled him out. It names the opponent with game status off and gives the real age of the
  projections. In get_news a condition with no date has published null.
- A renamed site keeps its own name when it cannot load, in messages and in the browser tool, and a
  static site does not mention the background service.
- The league tile no longer cuts off its last line on a phone, a player on no team is not shown on bye,
  and an alert that was partly out of date hands back what it dropped, so it can be sent again.

## 0.8.0

- A player's news and condition, from Sleeper always and ESPN by choice. One module reads them, so
  the page, the service route and the AI surface all say the same thing. Sleeper's record carries the
  injury status, the body part, the note and when it last moved, and works with every other source
  off. ESPN league news is a second source behind a switch, on by default for a self-hosted app and
  removable in site.json, and it carries a headline, a source, a time and a link out, never an
  article body. A headline is joined to a player by Sleeper's espn_id first and a normalised name
  second, over players on a team, and each item reports which of the two found it. A name held by two
  players resolves to neither. Two places read it: the News and condition section of a player
  profile, and a roster strip in the watchroom whose summary is worth reading closed.
- The owner can correct a projection, and every number worked out from it moves. One record against
  a Sleeper player id, applied by one adapter, so a single correction moves the lineup, the start and
  sit call, the waiver rows, the defense plan and the trade model together. A correction can set the
  projected points as a multiplier and a delta, the designation, the body part, the roster status, a
  note and the weeks it applies to. Ruling a player out withholds the projection rather than
  promising a zero. Every adjusted number is marked and carries Sleeper's own figure beside it, every
  page says how many corrections went into its numbers, and one view reads and removes them all. A
  finished week is still graded against what was projected before kickoff.
- An agent can read one league whole. get_snapshot answers what used to take six calls: the league
  and what it scores, every roster, the lineup the optimizer would start, this week's matchup, the
  news, the corrections in force with who wrote each one, and the age of every part separately. Every
  projection travels as points, Sleeper's own points and who moved it, so an agent that wrote a
  correction cannot read its own number back and agree with itself forever. A null says which kind it
  is: nobody expects the player to play, or Sleeper has nothing to say about him.
- An agent can correct a projection under its own name, and only its own. set_override is the one
  tool that writes. A reason is required and is stored as the record's note. The name on a record is
  stamped by the server from the name the client gave when it connected, so a payload cannot claim to
  be someone else. An agent may change and remove only its own records, the owner's are refused to
  every agent, and the owner can remove any of them. An agent's correction carries an expiry week so
  nothing it writes outlives the week it was reasoning about, and a 50 per agent cap sits under the
  500 total. Nothing is written back to Sleeper. The manage view shows the owner's corrections and
  the agents' apart, with the name, the reason and the expiry week on each. dist/llms.txt is new and
  served at /llms.txt, describing the read tools, the one write tool and the freshness rules.
- Every outside source is now a switch a host or the owner can turn off, and the app says what it
  lost rather than guessing. With NFL game status off there is no request to ESPN's scoreboard at
  all: who plays whom and who is on bye come from the Sleeper projections, no page claims a quarter,
  a clock or a score, the week is described by how many starters have points rather than called live,
  and the watchroom offers only the filters it can fill. A player whose team has no game that week
  reads as on bye, and only a week whose projections never arrived says its schedule is unavailable.
  A cold load asks ESPN for this week alone instead of five weeks.
- Player profiles, trade returns and a research view. A profile holds the recent scoring, the PPR,
  half and standard columns, the depth around him, the news and condition, and what a trade for him
  has returned.
- The Notifications page lists what was sent, and the sidebar counts what is new.
- The dashboard runs on a static host with no service behind it, instead of waiting fifteen seconds
  for an answer that was never coming. A page says where it is in its own markup, npm run manifest
  writes the file list a host copies, and a host that writes dist/site.json renames the app
  everywhere the name is drawn and adds up to six footer links. On a touch screen or a narrow one the
  small controls and the footer links are a 24px and a 34px target, decided in one place for every
  view. A mouse sees the layout it always saw.
- Fixes. A scoring key worth zero no longer counts as a projection, so a row holding only a category
  the league does not score reads as no projection instead of a confident 0.00, and a lineup built on
  it no longer calls itself complete. The profile's scoring columns read the projection from the same
  totals as the recent scoring they sit beside, rather than scoring it themselves. The waiver
  toolbar's select no longer grows to its longest option and pushes the page 9px sideways on a phone.
  A stored correction holding a season was compared as a number against the season Sleeper hands out
  as a string, so every such record was invisible and a correction would save and do nothing.
- The image takes the Alpine layer carrying the patched musl and zlib, which clears the two
  advisories that had the scan blocking every build. The content security policy is built from the
  origins the app declares it reaches, the build fails when a module crosses a tier, and the served
  player directory is a slim file rather than 15 MB.

## 0.7.1

- Kickers project their long field goals and their misses. Sleeper's kicker projections now list
  only total makes and attempts plus the under-50 buckets, so 50-plus makes (about half a kick a
  week, roughly 2.5 points where they score 5) and missed kicks went unscored. Both are now worked
  out from the totals, and only when the stat itself is missing.
- Start/sit treats a doubtful starter the way its own optimizer does, as unlikely to play, so benching
  him shows as a gain instead of a swap "worth" negative points. A starter whose team has no game
  this week counts as zero instead of making the whole lineup total unknown.
- Around the league no longer zeroes ruled-out players when the week shown is not the NFL's current
  one, matching start/sit and the rest of the dashboard.
- Opening Awaker from a notification no longer pins the analysis league from its link: switching
  leagues afterwards sticks across reloads.
- Clicking a depth-chart gap or "See offers" and then moving on before the season outlook loads no
  longer starts that search later, on whatever page you are on.
- Refresh updates the standings and odds when only past weeks or the schedule changed, the trade
  search respects a changed "Bias toward your gain", and clicking your league card while its season
  loads still opens your matchup.
- Keyboard focus returns to Refresh-style buttons once they finish working, and to the Theme button
  however its dialog closes.
- The service counts only failed sign-ins toward the sign-in limit, so bad attempts from behind a
  shared proxy address can no longer lock the owner out. An unparseable request address gets a 400
  instead of a logged server fault.

## 0.7.0

- Injury designations are colored everywhere a player appears: red when he is ruled out (Out, IR,
  PUP, suspended), orange when doubtful, yellow when questionable. The word is still there, so color
  is never the only signal.
- A player ruled out before his game projects zero for the week, not whatever Sleeper still lists
  for him. In start/sit, an Out starter counts for nothing, so benching him shows the gain it really
  is instead of a loss, and a slot nobody on the bench can fill says so. Around the league's live
  projections and win chances no longer count on him either. Once his game has kicked off, the
  pregame projection is shown as it was, and later weeks are not decided by today's status.
- The dashboard's code is split into modules: one state object, a renderer, event handling, and a
  module for each page, in place of a single 158 KB file. Nothing about how it looks or behaves
  changed. `npm run check` now catches a broken import before a browser does, and a new test draws
  every page from the demo and checks that names from Sleeper are always escaped.

## 0.6.0

- Leagues with more than 15 starting slots, such as IDP leagues, work everywhere. The lineup
  optimizer used to refuse them, which took week in review, start/sit and waivers down with it.
- Week in review grades a Tuesday claim of a player coming off his bye on the week he could
  actually play, rather than calling it an unused bid. Injured reserve and taxi players are no
  longer counted as bench points you could have started.
- A player who is out for one week no longer drops out of every trade and waiver calculation for
  the rest of the season. That week counts as zero; a healthy player missing a projection is still
  treated as unknown.
- A 60+ yard field goal is no longer counted twice in finished weeks, head-to-head ties count
  toward luck in median leagues, and taxi players are labelled as taxi rather than IR.
- A week's stats are only kept for a day once the week is settled, so a look on Sunday night no
  longer hides Monday night's game until Tuesday. Sleeper requests are retried briefly on 429 and
  server errors.
- Going after a player who is on his owner's IR or taxi squad says so, instead of returning nothing.
- The dashboard no longer loads fonts from Google; they ship with the app. Pages are compressed and
  revalidated instead of downloaded in full each time, and each script loads once.
- Keyboard focus and open panels survive the 45-second refresh, league cards open with Enter or
  Space, a broken saved preference or a failed script download no longer leaves the app stuck, and
  one error during a refresh no longer stops every refresh after it.
- **Security:** a blank `AWAKER_ADMIN_TOKEN=` no longer switches off a login still configured with
  the older `SUNDAY_ADMIN_TOKEN`, and `.env.example` leaves both token lines commented out.
  Signed-in owners and agents have their own request allowance, so anonymous traffic behind a
  reverse proxy cannot lock them out.
- **Changed:** an ntfy server over plain HTTP, including one on loopback, must now be named in
  `NTFY_URL` in the server environment. Any HTTPS server can still be chosen in the browser. If you
  saved an `http://` ntfy server in the browser, set `NTFY_URL` to it or deliveries will stop.
- `awaker --port` no longer overrides an `AWAKER_PUBLIC_URL` you have set, and `awaker mcp --port`
  now points the agent at that port without handing it the owner token. A `.env` copied from
  `.env.example` sets `AWAKER_PUBLIC_URL=http://127.0.0.1:4173`, so change or remove that line
  before using `--port`, or every request gets "Unrecognized host".
- Signing in has its own request allowance, a database restored from a backup is made private
  again, and a provider timeout says so instead of being reported as a bug.
- Unexpected server errors are logged, a push is no longer sent twice when settings are saved while
  it is in flight, and the database drops data from past seasons and old versions at startup.

## 0.5.0

- Season review now opens with the week in review: any finished week, every team in the league. Your
  result, the points your bench was holding, and what your own start/sit calls cost or gained
  against the lineup the projections advised before kickoff — because those are different numbers,
  and only the second one was a decision. Each call is graded avoidable, toss-up or defensible, an
  empty starting slot is charged in full, and the league table puts every team's bench and calls
  side by side. Below it, the week's waiver claims, free agents and trades, graded by what the
  players involved actually scored, with trades showing both sides and no verdict. Pick any finished
  week; they never change, so each one is kept on your device after the first look.
- An AI assistant connected over MCP can now read a finished week with `get_recap`. For every team
  in a league it reports the result, the points the roster left on its bench, and the waiver claims,
  free agents and trades processed that week, each graded by what the players involved went on to
  score. Start/sit calls are judged against what was projected before kickoff, not only against what
  happened, so a week separates the points that were lost from the decisions that lost them: a
  benched player who went off when the projections said to start someone else is luck, and only a
  call the projections argued against is marked avoidable. An empty starting slot is charged in
  full. Awaker still does the arithmetic; the assistant only reads it.
- Auto trades can now go after a player instead of only offering one. Pick anyone on another roster
  and it works out what it would take: every player of yours compared against him one for one, with
  the owner's gain as the price rather than a sanity check, so each offer is one they would actually
  answer. The cheapest is the place to open.
- The Auto trades toolbar is one sentence. "Looking for" chooses between any trade, a deal for one
  of your players, a way to get someone, and a way to get a position, and only that choice's control
  appears beside it. The button that was floated into the corner is back in the row, and the panel
  that called itself Filters & ranking without holding the ranking control is now Search settings;
  sorting stays with the offers it sorts. Shopping for a position from the depth chart sets the same
  control, so it is no longer a mode you can only reach from another page.
- Kicker projections were about a point and a half light in every league, everywhere in the app.
  Sleeper projects one combined 50-plus field goal bucket while almost every league scores 50-59 and
  60-plus separately, so that whole category silently scored nothing. Kickers now land within 0.02
  of Sleeper's own projection, the same as every other position. Scored results were never affected:
  finished weeks itemise the real buckets and already matched Sleeper exactly.
- The week in review grades a move on the week it can first affect, not the week Sleeper files it
  under. Waivers clear after the week's games, so most of a week's claims are really moves for the
  following week, and a player's points only count toward a move made before his own kickoff — a
  Sunday evening pickup cannot take credit for the afternoon. A move whose week has not been played
  says so and waits, rather than reporting points scored before it was made.
- A start/sit in the week in review now names the player who actually lost the slot. With two
  changes in one lineup the pairs were matched by points rather than by slot, which crossed them
  over and could announce that a receiver should have started ahead of a quarterback. Both lineups
  are read slot by slot, so the two players are always ones who could have held the same place. The
  totals were never affected. An unfilled slot also keeps its place now, instead of shifting every
  slot after it.

## 0.4.0

- Add a League outlook page. The rest of the schedule is played out 4,000 times to give every team
  its odds of making the playoffs, earning a bye and winning the title, its projected wins, what
  winning or losing this week does to those odds, and its likely final seed. It follows the
  league's own playoff size, median game and divisions. Power rankings blend results so far with
  the best lineup each roster projects to field, and results earn more weight as weeks pile up.
  The page also shows all-play record, luck, the schedule left, where each team's points come from
  by position (for the season so far or the roster ahead), results plotted against roster strength,
  and every weekly score against the league average.
- League outlook draws team shapes: a radar with one corner per position and the league average as
  a ring, so strengths stick out and holes cave in. Your team is always drawn, up to four others
  can be laid over it in their own colors, and everyone else can sit behind in grey. A table beside
  it gives the same numbers. Below it, a depth chart shows every team's QB, RB1, RB2, WR1 and so
  on, with the player and his points a game, colored by where that spot ranks in the league. Both
  follow the same switch between the season so far and the roster ahead.
- Every trade, in Auto trades, the builder and when shopping a player, now shows what it does to
  both teams' playoff odds. Only the two rosters are rated again, over the same weeks the trade was
  judged on, and both seasons are played with the same random numbers, so the change is the trade
  and not the dice.
- Click one of your own spots in the League outlook depth chart to look for an upgrade there. Auto
  trades opens showing only offers that bring back that position, says where your starter ranks,
  names the teams sitting on a better one they cannot start, and says where you have the most to
  offer.
- Add an Around the league page, a scoreboard for the whole league. Your matchup leads, then every
  other one, closest first, each head to head: the live score, where it is heading, a win-chance bar
  that is green when you are ahead and orange when you are behind, a one-word read (Toss-up, Upset
  brewing, Comfortable, Final), a meter of starters finished, playing and still to come, and the
  median line in leagues that use one. Below, the standings show the result each team is heading
  for and playoff odds colored by whether a team is in, on the bubble or out.
- Auto trades now finds two-for-one and one-for-two packages, the deals where one player for one
  player cannot work for both sides but a second player makes it fair. A package is only tried when
  the side sending two players already gains from each swap alone, the most promising thousand are
  evaluated, and the same deal with a different throw-in is listed once. Whoever receives two and
  has a full roster must cut someone: the offer names the player who never starts, or failing that
  the weakest, and never one of your protected players. The trade builder and the evaluate API
  accept uneven packages the same way, and alerts name your drop.
- The watchroom shows your benched players by default, tagged BN. Untick Show my bench to hide them.
- Open any matchup into both lineups, the way Sleeper shows one: starters slot by slot facing each
  other, then the benches, with each player's points, his projection before kickoff, the game clock
  and where he is heading while he plays, and how he finished against projection once he is done.
  Click a game on Around the league, or one of your league cards in the watchroom.
- Every page now opens with its answer. Start / sit says whether your lineup is set or names the
  swaps and what they are worth, and no longer prints every unchanged starter twice. The waiver wire
  leads with the best move, or says you are set, and fades players who are not a move. The defense
  planner gives a pick for every week, a pickup only when it clearly beats yours, and lists your
  defenses, then the free ones, then the ones you cannot have. Season review names who is carrying
  you and who is letting you down. League outlook starts with your own odds, power rank, projected
  wins and how much this week matters. Watchroom league cards show whether you are ahead or behind.
- Waiver pickups show what the add and its drop do to your playoff odds.
- Auto trades can be sorted by what is best for both teams, your points, their points, combined
  points, or the lift to your playoff odds. Offers are numbered and the list says how it is ranked.
- The waiver wire keeps its position checkboxes and loses the preset menu that did the same job.
- Fixes from a review of the whole app: this week's waiver list no longer fills up with free agents
  whose games are over, hiding the Monday player who would help; an alert whose push failed is sent
  once the cooldown ends instead of being forgotten when scans run more often than the cooldown;
  Shop one player no longer waits forever after a league, week or roster change; a browser tab left
  open picks up the daily injury and team updates; switching accounts during a refresh loads the new
  account's data; a hung refresh in service mode times out; a league toggled off just as a refresh
  lands is no longer lost; and a week is only called final when every starter's game is over.
- The Season review now loads after reconnecting in the browser, where it could wait forever.
- Add a Season review page. Every finished week shows what each of your players scored in your
  league's scoring against Sleeper's projection for that week, colored from well under to well
  over. Each player also gets his next three opponents rated Tough, Average or Easy from the points
  they have actually allowed to his position, and a short read such as Rolling, Sell high? or Shop
  or sit, with a shortcut to shop him. It needs two games before it judges anyone.

## 0.3.0

- Shop one player from Auto trades. Choose someone on your roster to see which teams he would
  start for, how much he adds to each lineup, how far he sits above a free agent, and the best
  returns from every team. The other team gains in each offer, and a cost to you is shown as one.
- Keep waiver advice and alerts working when a lineup has a hole. An injured or bye-week starter,
  or one league that has not drafted, used to mark everything incomplete, which hid every waiver
  suggestion in that league and paused background alerts for all leagues.
- Never lose an alert to a short outage. A push that cannot be delivered, or whose recheck cannot
  run, is offered again by the next check, and an opportunity that drops out and returns is not repeated.
- Changing a filter or threshold no longer silently swallows everything that now qualifies.
- Send the dashboard about fifty times less data on each refresh: a trimmed player directory that
  is not resent when unchanged, no unused season outlook, and compressed responses. The service no
  longer rewrites its state every minute or stores multi-megabyte snapshots.
- Shortlist waiver candidates at every position, so quarterbacks and defenses cannot crowd out the
  tight end who would start. Bench upgrades compare like with like, near-equal drops prefer the
  weaker player, and the upgrade bar scales with the window.
- Leagues switched off in My leagues can be switched back on, undrafted leagues are listed as such,
  a signed-out session goes to the sign-in page, a failed first load keeps retrying, and bench alerts
  no longer need waiver alerts to be on.
- Keep alerting when a new NFL week begins. The first check of each week used to be silent,
  which hid waiver pickups exactly when they are actionable. Only the first check after alerts are
  turned on is silent now.
- Back off after a failed background run, from two minutes up to an hour, instead of retrying every minute.
- Hide Switch account and Disconnect in My leagues when the server sets the account, where they
  only led to another page.
- Show a team defense with its team logo instead of initials, everywhere a player portrait appears.
- Stop treating scoring that projections never itemise as an error. It put a warning listing
  scoring keys at the top of every page and marked the data incomplete, which made every
  background check skip trades and waivers. It is now a line under Scoring details.
- Suggest bench upgrades on the waiver wire: a free agent who would not start but projects at
  least a point a week above a bench player your lineup never needs, with the same drop
  protections as lineup pickups. Notifications can include the best one per league, with its own bar.
- Save notification settings as you change them. The Save box is gone, and the page only writes
  the settings it owns, so it can no longer overwrite filters changed on the dashboard.
- Choose how alerts judge a move: trades by the average week over the rest of the season or by
  next week alone, and waiver pickups by this week, next week or the rest of the season.
- Remove the button that copied filters from the browser and the separate league exclusion box.
  Alerts already follow the Auto trades and Waiver wire filters and the leagues turned on in My leagues.
- Give notifications their own page in the sidebar, inside the dashboard's layout. Settings are
  short rows with switches, a status strip shows where pushes go and when the last and next
  checks are, and one Save covers the phone, alerts and summaries.
- Show each player's face and jersey number beside their name on the waiver wire,
  Start / sit, trade offers and the trade builder, using the watchroom's portrait.
- Set up phone notifications in the browser with no ntfy account. **Agents & updates** now edits
  the ntfy server (default `https://ntfy.sh`), topic and an optional access token, generates a
  random topic, shows the address to subscribe to, and sends a test that reports why ntfy
  refused it. Changes apply without a restart. `NTFY_URL`, `NTFY_TOPIC` and `NTFY_TOKEN` remain
  as defaults until something is saved, only the topic is required, and a saved token is never
  returned by the API and is dropped when the server changes. On a service without owner tokens,
  anyone who can reach it can now change where notifications go.
- Scan for opportunities every 6 hours by default (1, 3, 6, 12 or 24) instead of every 15
  minutes, and cover waiver pickups as well as trades, each with its own toggle and minimum
  projected gain. Everything new in a scan arrives as one notification, such as
  "Awaker: 2 trades, 1 waiver pickup". Findings held by quiet hours are sent when they end.
  Settings shows the last scan, what it found and when the next is due, and adds **Scan now**.
- Make the Docker quick start a single command with a data volume, and document moving from
  the two 0.2.0 containers to the single image.
- Make the background service's owner and agent tokens optional. Without them there is
  no login, which suits a personal machine or a trusted network. Setting both keeps the
  previous owner and agent roles for a service reachable more widely, and setting only
  one is still rejected.
- Skip a missing `.env` in the service Compose files instead of failing to start.
- Collapse the dashboard and the background service into one application and one image.
  Starting it serves the dashboard; setting `SLEEPER_USERNAME` also runs the API and
  scheduled reports. The separate `awaker-service` image, `compose.service.yaml` and
  `compose.ghcr*.yaml` files are gone, replaced by `compose.yaml` plus `compose.build.yaml`.
- Require `SLEEPER_USERNAME` (or `awaker service --username NAME`) to start the background
  service, and fix the reported account at startup. It can no longer be changed through the
  browser or API, so an open service keeps reporting on your leagues only. The startup message
  names the account an existing database already used.
- Drop the launcher's demand for tokens before starting the service, which the optional-token
  change had left in place.

## 0.2.0

- Add GHCR publication for dashboard and service images on AMD64 and ARM64, gated by CI and vulnerability scans, with provenance and SBOMs.
- Remove vulnerable unused package-manager dependencies from pinned runtime images.
- Bound provider responses, MCP input, and concurrent HTTP analysis. Reject inherited schema fields and invalid timezone types.
- Add weekly image vulnerability scans and GHCR Compose examples.
- Rewrite onboarding with Python and Docker quick starts and real demo screenshots.

- Add a pip/pipx-installable launcher with bundled Node, persistent user configuration, and installed-wheel CI on Linux, macOS, and Windows.

- License Awaker under MIT.
- Rename the application to Awaker with updated branding, favicon, MCP identity, and configuration examples.
- Preserve existing browser preferences, legacy environment variables, and SQLite databases.
- Add a Node-only dashboard launch command and safe first-run token generation.
- Harden HTTP authentication, JSON body limits, static file access, security headers, and shutdown handling.
- Add a minimal service health endpoint and unprivileged Docker deployments.
- Add CI for Node 22 and 24, container startup and persistence, and full-history secret scanning.
- Document hosting, backup, migration, contribution, security reporting, and release steps.
