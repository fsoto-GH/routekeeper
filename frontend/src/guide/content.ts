/**
 * What the guide says. When a feature changes, change its section here.
 *
 * Bodies use a little Markdown (see markdown.ts): paragraphs, "#### " headings, "- " and "1. " lists,
 * **bold** and [links](#guide/section). Bold is only for words that are on the screen: a test looks them up.
 */
import { HANDBOOK_LEAVING, PERMANENT_CONTROLS } from "../lib/rusa";

export type SectionId =
  | "how-it-works" | "route-and-ride" | "connecting"
  | "differences" | "deciding" | "the-map"
  | "creating" | "railroad-crossings" | "map-icons"
  | "checking" | "cues" | "controls" | "adding-cues" | "coming-back"
  | "accuracy" | "limits" | "problems";

export interface Section {
  id: SectionId;
  title: string;
  /** One sentence: what this section answers. */
  summary: string;
  /** Other words that someone may search for. */
  keywords?: string;
  body: string;
}

export interface Category {
  title: string;
  sections: Section[];
}

export const INTRO =
  "routekeeper compares a RideWithGPS route with a ride, shows where the rider left the route, and puts the changes you want in a new copy. The original route is never changed.";

export const GUIDE: Category[] = [
  {
    title: "Start",
    sections: [
      {
        id: "how-it-works",
        title: "How It Works",
        summary: "From a pre-ride to an updated copy of the route.",
        keywords: "overview steps workflow brevet rusa organizer approval",
        body: `
1. **Compare**: give the route and the ride. See [Route and Ride](#guide/route-and-ride).
2. Decide for each difference: **Use my line** or **Keep the route**. See [Deciding](#guide/deciding).
3. **Create an edited copy** makes a new route on your RideWithGPS account. See [Creating the Copy](#guide/creating).
4. Check the cues of the copy, add what is missing, and save. See [Checking the Copy](#guide/checking).

RUSA approves brevet routes, so the original is only read. All changes go into the copy.
`,
      },
      {
        id: "route-and-ride",
        title: "Route and Ride",
        summary: "What you can compare.",
        keywords: "gpx fit file upload garmin wahoo link number reverse permanent start anywhere",
        body: `
#### The Route

Paste the link of a RideWithGPS route, or its number. **Recently Compared** lists your last five.

#### The Ride

- **RideWithGPS**: pick one of your own rides. This needs a [connection](#guide/connecting).
- **GPX or FIT file**: up to 5 files of 15 MB each, 30 MB together. Use several when one ride was recorded in parts.

A ride may start anywhere on the route and may go in reverse. Your line is turned around where that is needed. Stops, pauses and wrong GPS jumps are taken out before comparing.
`,
      },
      {
        id: "connecting",
        title: "Connecting and Privacy",
        summary: "What needs your RideWithGPS account, and what is kept.",
        keywords: "sign in login account token store data cookie private oauth",
        body: `
A public route and a file work without connecting. Connect RideWithGPS to read private routes, to pick one of your rides, and to make or change a copy.

- There is no routekeeper account, and the server keeps no routes, rides or files.
- This browser remembers the units, the routes and copies you looked at last, and cue changes that you did not save yet.
- When you look at a map, or look up roads and crossings, your browser asks OpenFreeMap for that area.
`,
      },
    ],
  },
  {
    title: "Compare",
    sections: [
      {
        id: "differences",
        title: "Reading the Differences",
        summary: "What the list shows and what each kind means.",
        keywords: "detour spur gap skip control list numbers doubles back coverage",
        body: `
Each row shows where it is along the route, the nearest control, and how much longer or shorter your line is. Riding away from the route for less than 200 m is not listed.

#### Possible Route Changes

- **Left the route**: you took another way.
- **Skipped part of the route**: the route has a piece that you did not ride.
- **Route doubles back**: the route goes over the same stretch more often than you did. This is often a drawing mistake.

#### Other Differences

- **Out and back**: you left the route and came back to the same place.
- **Stop at a control**: this looks like a normal stop.
- **No ride data**: your ride has no points there, so that part was not checked.
`,
      },
      {
        id: "deciding",
        title: "Deciding",
        summary: "Use your line or keep the route, and fine-tune the line.",
        keywords: "use my line keep the route side trip follow roads snap gps noise wobble similarity percent",
        body: `
**Use my line** puts your line in the copy. **Keep the route** leaves the route as it is. Everything under **Possible Route Changes** needs a decision. The others stay out of the copy unless you use them.

Once you have decided one, **Next to decide** goes to the next one along the route, and at the end back to any you passed over.

#### Side Trips

When you left your line and came back to it, such as for a store or after a wrong turn, a tick box offers to leave that out. It is already ticked when you went out and back along the same road, unless that took you to a control. Untick it to keep that part.

#### Follow the Roads

**Follow the roads on the map** puts your line on the roads instead of on the GPS points. It only does that where one road clearly fits. Where two fit, such as a road and the path beside it, or none does, the line stays on your GPS line and the page says so. Untick it to use the GPS line everywhere. If the map could not be loaded, **Try the road map again** asks for it once more.

#### Changes Through the Start

A change that runs through the start of a loop has to be made by hand on RideWithGPS.
`,
      },
      {
        id: "the-map",
        title: "The Map",
        summary: "Colours, arrows and moving around.",
        keywords: "legend colors colours arrows zoom distance markers resize panel google maps street view satellite link",
        body: `
- On a wide screen, the legend under the map names the lines that are on it. Arrows show the riding direction, and the dots show the distance.
- Click a number on the map, or a row in the list, to go there. **Show whole route** goes back.
- Click any line, such as the route or your ride, and then **Open in Google Maps** to see that place there. Google only gets the place when you open the link.
- On a computer, drag the edge between the list and the map to make the list wider.
`,
      },
    ],
  },
  {
    title: "Make the Copy",
    sections: [
      {
        id: "creating",
        title: "Creating the Copy",
        summary: "What goes into the new route and who can see it.",
        keywords: "public private visibility name upload cues controls stops points of interest",
        body: `
**Create an edited copy** opens once everything is decided. The copy gets:

- the line of the original with your changes
- the cues that still apply, and new cues for the turns on your line, with road names from the map
- the controls and other points of interest of the original
- a [map icon](#guide/map-icons) for each control that has none

#### Who Can See It

A copy is **Public** unless you pick **Private**. RideWithGPS first gives every new route the default of your account, so a private copy can be visible for a few seconds. You can change it later on RideWithGPS.

Making a copy can take up to a minute. If no answer comes, look at your routes on RideWithGPS before you try again.
`,
      },
      {
        id: "railroad-crossings",
        title: "Railroad Crossings",
        summary: "Find tracks across the route and warn riders about them.",
        keywords: "rail train tracks hazard danger caution icon poi point of interest warning diagonal map",
        body: `
**Find railroad crossings**, or **Find** on the page of a copy, looks on the map for tracks across the whole line of the copy. It lists the places that miss a warning, and marks them on the map. For a 400 km route it loads about 9 MB.

Pick a crossing to see it on the map. Tick the ones that should get a warning in the copy. When you change a decision, it looks again and keeps your ticks.

Tick crossings before you create the copy to get both a cue and a [map icon](#guide/map-icons). Afterwards only the cue can be added here. Within 160 m of a control you only get the cue, so that the icon cannot push the control off the cue sheet.

#### What Is Left Out

Bridges and tunnels, and tracks that run along the road. Tracks at less than 45 degrees to the road are called diagonal, because they can catch a wheel. The map can be wrong or out of date, so check each place.
`,
      },
      {
        id: "map-icons",
        title: "Cues and Map Icons",
        summary: "Why a cue has no icon on the map, and how to get one.",
        keywords: "poi point of interest icon control caution railroad organization club account personal ridewithgps",
        body: `
RideWithGPS keeps two separate things:

- A cue is on the cue sheet, and a GPS device can announce it. It is not an icon on the map of RideWithGPS.
- A point of interest is the icon on that map.

routekeeper can only add icons while it creates a copy, because RideWithGPS does not let other programs change them later on the route of a personal account. The copy gets:

- every icon of the original
- an icon for each control that has a cue but no icon close by. The window where you create the copy names them.
- an icon for each [railroad crossing](#guide/railroad-crossings) that you tick

A control with another icon within 160 m gets none, so that there are never two in one place. The new icons are listed under **New** Map Icons on the page of the copy.

To add, move or remove an icon after that, edit the copy on RideWithGPS.
`,
      },
    ],
  },
  {
    title: "Check the Copy",
    sections: [
      {
        id: "checking",
        title: "Checking the Copy",
        summary: "The page that compares the copy with the original.",
        keywords: "what changed diff verify share edited ridewithgps read again",
        body: `
**What Changed** lists each stretch that is not the same as the original. Pick one to see both lines on the map.

Under it are the cues to look at. See [Checking Cues](#guide/cues).

If you edit the copy on RideWithGPS, press **Edited it there? Read it again** to see it here.
`,
      },
      {
        id: "cues",
        title: "Checking Cues",
        summary: "What the lists mean, and how to edit, remove and save.",
        keywords: "check new cues wrong reworded removed keep edit undo save missing controls",
        body: `
- **Missing** Controls are no longer on the cue sheet. If riders need them, [add a cue](#guide/adding-cues) with the symbol Control. That does not bring back their [map icon](#guide/map-icons).
- **New** Cues are not on the original. Check each one. Pick it to edit or remove it.
- **New** Map Icons are on the map of RideWithGPS. Pick one to see its place. Change or remove it there.
- **Check** Cues are old cues right where the route changes, so they may be wrong now. **Keep**, **Edit** or **Remove** each.
- **Reworded** and **Removed** Cues are there to look back at.

#### Saving

Edits, removals and new cues wait in this browser until you save them to the copy. **Keep** is a note to yourself and changes nothing on RideWithGPS. If one of those cues was changed on RideWithGPS in the meantime, nothing is saved and the page tells you.

Cues can only be changed here on a copy that routekeeper made.
`,
      },
      {
        id: "controls",
        title: "Controls on the Cue Sheet",
        summary: "What each control needs, and how to add it.",
        keywords: "control controle checkpoint rusa leave depart photo type symbol permanent brevet",
        body: `
- [RUSA's rules for permanents](${PERMANENT_CONTROLS}) ask for a cue of the type Control at each control, and a cue for how to leave it.
- For brevets, [RUSA's handbook for organizers](${HANDBOOK_LEAVING}) asks for clear instructions for leaving. Where the rider just goes on along the same road, it does not require one.

**Controls** lists the ones that miss something:

- **Make it a Control cue** changes only the type of a cue that is there already.
- **Add a Control cue** is for a control that is only an icon on the map. The text comes from the icon.
- **Add how to leave** puts your own words right after the control, such as "Left from store".

A turn or an instruction within 160 m after the control counts as how to leave. The finish does not need one. A new cue stays in this list, and nothing is saved until you save the copy. It does not add a [map icon](#guide/map-icons).

This only looks at whether the cues are there. Check yourself that the text is right, such as the address, what to photograph, and the time limits.
`,
      },
      {
        id: "adding-cues",
        title: "Adding a Cue",
        summary: "Put a cue anywhere on the copy.",
        keywords: "new cue hazard gravel store food control warning click map distance symbol",
        body: `
A cue goes on the cue sheet. It does not add a [map icon](#guide/map-icons).

1. Press **Add** next to **Custom Cues**.
2. Click the route on the map, or type the distance.
3. Write the text and pick a symbol, then press **Add**.

If the route comes by that place more than once, the page asks which time you mean. It stays in that list until you save it.

RideWithGPS keeps a cue on a point of the line. Where those points are far apart, it can land a little before the place you picked.
`,
      },
      {
        id: "coming-back",
        title: "Coming Back Later",
        summary: "Open a copy again, here or in another browser.",
        keywords: "bookmark link reopen share already made copy address",
        body: `
The page of a copy has its own address, so you can bookmark it or send it to someone. You can also open a copy on the start page, under **Already Made a Copy?**

Nothing about the copy is stored. The page reads both routes from RideWithGPS each time, so it shows them as they are now. Cue changes that you did not save are only in the browser where you made them.

A comparison stays on the page with everything you decided, until you make another one. **Back to the comparison** on the start page goes back to it. Reloading or closing the page ends it, so the page warns you first.
`,
      },
    ],
  },
  {
    title: "Good to Know",
    sections: [
      {
        id: "accuracy",
        title: "How Exact It Is",
        summary: "Where distances, road names and crossings come from.",
        keywords: "openstreetmap accuracy distance difference road names wrong missing",
        body: `
- Roads, road names and railroad tracks come from OpenStreetMap. They can be missing, old, or not the same as on the signs. A cue without a clear road name says so.
- Distances on the page of a copy are the ones RideWithGPS shows. They are about 0.1% longer than the ones in a comparison.
- Turns are found from the shape of your line. Three or more turns close together get one cue. Where your line goes back the way it came, the cue says "Turn around".
`,
      },
      {
        id: "limits",
        title: "Limits",
        summary: "How much you can do in a while.",
        keywords: "too many requests wait rate limit size",
        body: `
- 10 comparisons in 10 minutes
- 10 copies in an hour
- 60 times saving cues in an hour
- 5 files for a ride, 15 MB each and 30 MB together
- 500,000 GPS points for a ride: one every second for almost six days

A comparison that takes longer than 2 minutes is stopped.
`,
      },
      {
        id: "problems",
        title: "When Something Goes Wrong",
        summary: "What to do about the most common problems.",
        keywords: "error help not found refused expired failed private 404 crossings missing",
        body: `
- The route cannot be read: it may be private. Connect the account that can see it.
- The route has changed since you compared it: compare again, because the distances no longer fit.
- The connection has expired: connect again. What you decided on this page stays.
- The map or the crossings do not load: check your connection and try again. Everything else works without the map. If the page offers **Reload the page**, routekeeper was probably updated while the page was open.
- The answer cannot be used, or a screen stopped working: reload the page to get its newest version. If you run routekeeper on your own computer, restart it too. Unsaved cue changes stay in this browser, but a comparison has to be made again.
- A crossing is not found: the map may not have those tracks. [Add a cue](#guide/adding-cues) there yourself.
`,
      },
    ],
  },
];

export const SECTIONS = GUIDE.flatMap((c) => c.sections);
export const sectionOf = (id: string | null) => SECTIONS.find((s) => s.id === id) ?? null;
