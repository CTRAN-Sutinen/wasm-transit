# The apps

Each app does one job for one kind of user. Each one has its own web
address, and is deployed, updated, and rolled back on its own. The
server also has a start page that lists every app it offers, which is
handy for testing.

## Ride now

**For riders, on their phones.**

Ride now helps a rider take a trip today. It finds stops and
addresses, shows the next departures with live times, and plans trips
on a map. It shows where each bus is, and keeps the rider's saved
stops. It installs like an app and works offline.

**Server:** not needed. With a server it also shows staff-entered
detours and cancellations, searches addresses, and picks up schedule
changes published ahead of time.

## Stop display

**For a screen at a stop or transit center.**

The stop display shows the next departures at one stop, grouped by
route and destination. It shows live times, alerts, and detours. It
runs for weeks with no one watching it, and keeps working if the
network drops.

**Server:** not needed. With a server it also shows staff-entered
detours and cancellations, and picks up schedule changes published
ahead of time.

## Service design

**For service planners.**

Service design helps plan a service change. It shows how the network
performs today, who it reaches, and what a proposed change costs. When
the change is ready, it publishes it for a future date.

**Server:** needed now and then. See "When the server is away" below.

## Service change

**For service planners.**

Service change is a second way to plan a service change, built to
compare with Service design. Its plans sit on a timeline: the
schedule running today, the ones before it, and the ones coming.
A published schedule never changes in place; you copy it into a
draft and change the draft. It follows the steps of the work in
order: set up the plan and its calendar (which service runs on which
days, holidays included), scan how often each route runs hour by
hour, look up any stop (where it is, what it is, the stops of a
transit center, and every route that stops there; then move all its
visits to another stop, or stop serving it), add a new route (its stops picked in order,
including new stops from the Stops app, and its trips by how often
they run), change one route's day (its trips one at a time too, and
its name, or retire it), see each way a route runs on a map (add a
stop near its line, drop one, or redraw the line along the streets),
check the buses and hours the change
needs (each bus's day drawn as a bar, with its trips one click away),
and review the whole proposal for weekdays, Saturdays and
Sundays, against a plan you choose there.

**Server:** needed now and then. See "When the server is away" below.

## Stops

**For staff who look after the stops themselves.**

Stops keeps each stop's own story, apart from the schedules: when it
was planned, permitted, built, put in service, suspended for a while,
or retired. Every job gets the whole screen.

- **Stops** shows every stop on a chosen day, coloured by where it is
  in that story, on a map beside a list or as a table. On a phone at
  the stop, "Nearby stops" lists the stops closest to you first.
- **Work** is a table of the work asked for at every stop, by status
  and kind of job.
- **Feed review** shows how the agency's latest schedule feed differs
  from the stops record, with a link to each stop.

A stop opens as a page: where it is, what is there, which routes stop
there that day, the work asked for there, its last site survey, and
everything that has happened to it. From there:

- **Record change**: a new stage, a suspension and the return, a move,
  or new details. It offers only the changes the stop can take that
  day, and says in one line what will be saved.
- **Survey**: the paper stop worksheet as one page, with a list of its
  sections beside it showing how far each is filled. Each answer starts
  from the record, so you only change what has changed, and the side
  column lists the differences before you save. A survey you have not
  finished stays on the device until you save it. On a phone it fills
  the screen.
- **Request work**: the paper installation sheet as a page. A request
  shows where it stands (draft, submitted, work order open, completed)
  and the next step: submit it, open its work order, complete it, then
  update the stop's record. If the stop has been retired while the
  request is still open, the request says so when you open it.
- **Report issue**: a description and photos, saved as a draft request
  for the planning team to finish.

Place a new stop, or move one, by clicking the map, or type its
latitude and longitude as measured at the stop. A typed point is saved
exactly as typed. "Use my location" gives a starting point. Add photos
from the phone's camera, or a site drawing, to a survey or a request;
only people who are signed in can see them. Sign in to save a change;
looking needs no sign-in. The survey records you as the surveyor, from
your sign-in. A change entered wrong is corrected, not added to.
Schedules read these stops but never change them.

**Server:** needed now and then. See "When the server is away" below.

## Disruptions

**For anyone who answers for today's service: dispatch, communications,
and customer service.**

Disruptions shows what is wrong with service today on a large map:
the buses running late or early, the trips that are cancelled, the
stops that are closed, and the stops a detour misses.

- **Status** lists each route with a problem as a card: what is
  cancelled, detoured, or closed, whether riders have an alert about
  it, and the latest note. Search for a route or a stop to see only
  what affects it. A transit center includes all of its bays.
  - A route also lists its buses: how late or early each one is, and
    its next stop. Pick a bus to see each stop of its trip, when it is
    scheduled there, and when it is expected. The map draws the trip.
  - A stop also lists what leaves next, with live times and the
    alerts about it. Pick a departure to see its trip.
- **Alerts** lists what riders have not been told about yet, each with
  "Start alert", and the agency's alerts: in force, upcoming, drafts,
  and ended. Edit one, or end it now.
- **Dispatch** lists first what riders have not been told about yet,
  each with "Add note" and "Start alert". Below it, cancel trips that
  the CAD feed does not carry yet: pick a block, then tick its trips,
  or cancel the block from a time on, and say why. The reason is kept
  as a note on each cancel. "Restore" undoes one of dispatch's
  cancels. Then come the cancelled trips, from the CAD feed and from
  dispatch, the detours, and today's notes. Add a note about the day, a
  route, a block, or a stop. Each bus's lateness is in Status.

Writing an alert starts with what is known: a cancelled trip's alert
already names the trip, the day, and what it explains. Pick a template
to fill in the wording, the route, and the date. Add routes or stops
by searching, or click stops on the map. Under each stop, pick the
routes it applies to: "Every route" is every route that stops there,
and picking routes makes a line for each route at that stop. Write the text in English and
in any other language your riders read.

Beside the form, "What riders see" shows what each line under
"Applies to" will actually reach today. A line that names a route and
a stop means that route at that stop only, not the route's other stops
and not other routes there. Each line shows how it is written into the
feed riders' apps read, and how many departures it reaches. You are
warned when a line reaches nothing, or names a transit center whose
buses leave from its bays. "Preview" shows a real stop board with your
alert on it, and you can download the feed it makes. Save a draft, or
publish it to riders.

Open a cancelled trip to see every stop it would have served, its path
on the map, the next trip, and its notes. Add a note there instead of
sending an email; it shows who wrote it and when. Notes are for staff
only and never reach riders, and they cannot be deleted. Cancelled trips come from two places, the
dispatch record and the live feed, and each is listed as it comes.

**Server:** needed now and then. See "When the server is away" below.

## Access policy (demo)

**For whoever decides who may change the agency's record.**

Access policy edits the rules that say which roles may read, write,
audit, or administer each part of the record. Open a policy file, or
start a new one, and add, edit, or remove rules. The page checks the
policy as you go and lists each role's permissions. Save the policy as
a file. The demo does not read or change the server's policy.

**Server:** not needed.

## When the server is away

The staff apps (Service design, Service change, Stops, and Disruptions)
install like an app and keep working when the server does not answer
for a while. Open each one once while the server answers, so the device
keeps a copy of it.

- The app works from the data it last read, and says so: "Offline ·
  data as of 4:05 PM".
- What you save waits on the device. The app shows how many changes
  wait to be sent. Closing or reloading the page keeps them.
- When the server answers again, the app sends them in the order you
  made them. Each is saved once, even if a send has to be repeated.
- If you are not signed in, the changes wait until you sign in.
- The server still checks each change when it arrives. If someone else
  changed the same thing in the meantime, or the change no longer fits,
  the app keeps your change and shows why it was not saved. You choose
  to send it again or discard it. Nothing is dropped without telling
  you.
- A new version of an app waits until you choose Reload. It never
  reloads the page while you are working.

## Read next

[How it works](how-it-works.md) follows one stop display from
start-up to the departures on its screen.
