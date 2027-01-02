# User guide

How to use Elysion (in German: [Benutzerhandbuch](./user-guide.de.md)): boards and rooms, working together on a canvas, sharing, going back to earlier versions, and running a workshop with the agenda, the timer and the dot voting.
To run Elysion first see [self-hosting](./self-hosting.md) or the demo in the [README](../README.md#demo). The screenshots are from the demo
stack with two people, `guest` and `dev`, working on a retrospective board.

To try Elysion without installing anything, open the [live demo](https://gravionlabs.github.io/elysion/demo/). It has boards and rooms, templates, drawing with images, dot voting and the timer, versions and sharing with made-up people, in English and German, and you are signed in as a made-up person. Its data stays in your browser. Administration, the audit log, webhooks, access tokens and working with other people are left out.

## Log in

Open Elysion in the browser (<http://localhost> in the demo). You are sent to the login page of the identity provider (Keycloak); the demo has
the users `dev`, `dev1` and `dev2`, and the password is the username. Somebody has to log in once before they can be added to a board or a
room by their e-mail address.

## Sign up from an invitation

Somebody can send you a link that lets you into a board or a room (see [Sharing a board](#sharing-a-board)). Open it: if you are not signed
in, the page offers **Sign in** and **Create an account**. Sign in if you have an account. If you have none, **Create an account** asks for
your first name, last name, e-mail address and a password of at least 8 characters; then sign in with the new account and you land on the
board or room of the link. There is no other way to register: without a valid link nobody can create an account. An address that has an
account already is refused (sign in with it instead). A link that has expired, was revoked or has been used as often as it allows says so: ask for a new one.
Where the operator has not switched sign-up on (for example where everybody signs in with a company account), the form says so.

## Language

Elysion opens in the language your browser asks for (German or English, otherwise English). To change it, open the menu under your name at
the top right and choose **English** or **Deutsch**; the page loads again, the choice is kept in your browser and holds for every page. The address does not change.

## Boards and rooms

![The board overview](images/01-boards.png)

The start page lists **your boards**: the ones you made and the ones shared with you. A card shows a small picture of the board (made when someone who can edit it last left it; the board's initials until then), its name and the date
its content was last changed (or it was made, if it was never saved); the room it is in is shown as a small label.

- The first time, the list has a board **Welcome to Elysion** (unless your operator switched that off), made for you to show sticky notes, voting and the timer; delete it like any other.
- **New board** opens a form with the name and **Start from**: a blank board or a template (Brainstorming, Kanban, Retrospective, Welcome to Elysion, the [workshop templates](#templates), and your own,
  see [Templates](#templates)).
- **Search** (press `/` to jump to it) keeps the boards whose name contains what you type; the search is in the address, so a reload keeps it.
  **Sort by** orders the list by newest, name, last opened or last changed, and the browser remembers your choice.
- **Recently opened** shows the last six boards you opened above the list, once the list has more than 12 boards (not in a room, and not
  while you search).
- The **star** on a card (or in the top bar of a board) makes the board a **favorite**: it shows up under **Favorites** on the left and
  comes first in the list of all boards. Stars are yours alone.
- On a card, the icons in the corner **move** the board to a room, **duplicate** it and **delete** it (delete asks first and cannot be undone).
- **Rooms** (the list on the left) are shared spaces for the boards of a team. **+ New room** makes one; the room's page has **Rename**,
  **Members** and **Delete room**. Everybody in a room can open its boards, with the role they have in the room (owner, editor or viewer);
  a board can also be shared with people on its own. Drag a card onto a room, or use the move icon, to put a board in it.

![A room with its boards](images/04-room.png)

![The new board form with the templates](images/02-new-board.png)

## The introduction

The first time you open your sample board, a card offers to show you around. **Start the introduction** begins it, **Not now** closes the
offer for good. You try each tool on the board itself; the card says what to do, a ring marks the control, and the card moves on when you
have done it. **Skip** goes on without a step, **End** (or Escape in the card) stops. The steps:

1. Add a sticky note.
2. Change its text.
3. Move the note and the view.
4. Connect two notes (with only one note on the board, add another one first).
5. Start a timer. Others on the board see it too.
6. Try a voting: select notes, start it, give a vote and end it. While it is open, nobody can change the board.
7. Invite others with **Share** (only for owners of the board; others have six steps).

At the end you can make a board of your own. A reload keeps your place, in this browser. To see the introduction again, or to start it
on any board you may edit, open the canvas menu (`⋯`) and choose **Start the introduction** below **Help**. It starts at the first step,
also while it is running. The item is disabled while a voting is open, and viewers do not have it.

## The board

![The board with the top bar and the toolbar](images/03-board.png)

A board is an endless canvas (drawn by [Excalidraw](https://excalidraw.com)) that everybody on it edits at the same time. **Connected** in the top
bar means your changes are being sent; if the connection drops, Elysion reconnects by itself and merges what happened meanwhile.

**Top bar, from the left:** _All boards_, the board's name (click to rename), the favorite star, the connection state; then **Timer**,
**Voting**, **Agenda** and **Present** in the middle; then the people on the board, **Share** (for owners), the **Board** menu and your account menu.
The **Board** menu holds **Import**, **Templates**, **Export**, **Library** and **History**; a viewer finds only **Export** and **History**
there, and has no **Present** button. The account menu, on every page, holds the [theme](#light-and-dark), the language, your access tokens
and **Log out**.

**The toolbar at the bottom** has undo and redo, the hand (move the view), the selection tool, rectangle, diamond, ellipse, arrow, line, freehand
drawing, text, the **sticky note**, the [**stamp**](#stamps), the **Frame** tool (or press **F**; drag a rectangle around a part of the board to make a frame for the agenda and for the pages of a PDF), the eraser, and the zoom controls (zoom out, the zoom level, zoom in, fit the board in the window), and **Insert image**. An image is a PNG, JPEG, GIF, WebP or SVG file of up to 4 MB
(a board holds up to 200); choose it, paste it or drop it on the board. **Several files dropped together** are laid out in a row at the drop point (a paste
puts them in the middle of what you see), each at most half as high as your view and with its proportions kept, and they are selected so that you can move them
together. An SVG is turned into a picture (PNG) first. The others see the images a moment later, and they are still there after a reload. A viewer sees the
images but cannot add any. A file that is too large, of another type or one too many is refused with a message that names it and does not stay on the board.
The `⋯` button opens the canvas menu with the grid settings, among others: **Show grid** (a quiet dot grid in the background; `Ctrl+'` toggles it), **Snap to grid** (elements line up on the grid points, whether the dots are shown or not), **Snap to objects** (while you drag or resize, an element snaps to the edges and centers of the others, with red guide lines) and the grid size. The grid and the guides are on by default and belong to the board: everybody on it sees the same ones, and only editors change them. Below them are, for editors, [**Field name…**](#names-of-fields), then **Help** and, again for editors, [**Start the introduction**](#the-introduction) and **Clear canvas…**, which asks first. The small **map** at the bottom left shows the whole board and
the part you see; click or drag in it to move there.

### Sticky notes

![The sticky note colors](images/15-sticky-colors.png)

The sticky note button makes a note in the current color (or press **N**). The small arrow next to it opens the eight colors: yellow, orange,
red, pink, purple, blue, teal and green. Double-click a note to write in it. Notes, shapes and arrows work as in Excalidraw: drag to move,
drag the handles to resize, and the property panel on the left appears when something is selected.

With only sticky notes selected, a small bar next to them has the eight colors instead of the panel: press one to recolor all selected notes
(**Undo** takes it back in one step). Below the colors are the text sizes **S, M, L, XL**, which size the text of all selected notes,
**Duplicate** (like Ctrl+D or Cmd+D) and **Delete** (like the Delete key). **More options** (`⋯`) opens the panel for this selection.

### Names of fields

An area or a field of a board, such as the parts of a workshop template, can have a name of its own. Select one rectangle, ellipse,
diamond, frame or text (a shape with text in it counts as one), open the canvas menu (`⋯`) and choose **Field name…**. Type the name
(1 to 120 characters) and press Enter or **Save**; Escape or **Cancel** leaves it as it was, and **Remove** takes it away.
**Undo** takes a change back. Two fields may have the same name; the dialog tells you, and does not mind capitals or spaces around `/`.
The name stays with the element: in copies, templates and `.excalidraw` files too. Viewers do not have the item, and during an open
voting it is disabled.

In the same dialog a field can get a **Meaning**, so that a program that reads the board knows what it is for, however a team words
it: **None**, **Action** or **Past action**. With one chosen, also choose the **Part** (an action: **What**, **Who**, **By when** or
**Success**; a past action: **What**, **Who**, **Status** or **Effect**) and the **Number**, 1 to 100: fields with the same number
belong together, such as the What and the Who of one action. The dialog proposes the lowest number that this part does not have yet
on the board, and tells you when another element has the same meaning, part and number; you can still save it. A field can have a
name, a meaning, both or none. **Save** stores both and **Remove** takes both away, each as one step for **Undo**. A meaning stays
with the element like a name does, and viewers and an open voting have the same limits.

**Show field names** in the canvas menu shows the names as small labels at the top left corner of their elements. It is off at first and
applies to you and this visit only: nobody else sees it, and a reload turns it off. A long name is cut; hold the mouse over the label to
read all of it. A field with a meaning has a label too, which shows it, as in **Action 1: Who**, followed by the name if there is
one. A name, or a meaning with its part and number, that is on the board more than once is marked with **⧉ double**. A click on a label, or Enter on it, opens the
**Field name** dialog, also for a locked element, such as an area of a template, which stays locked and in its place. Viewers, and
everybody during an open voting, can only read the labels. Far zoomed out (below 30 %) or with very many names in view, only as many
labels are shown as do not cover each other. Labels are not part of PNG, SVG or PDF exports, board previews or the minimap.

### Stamps

A stamp is a small icon to answer with: a smiley, a thumb, a heart, a star, a check mark. The stamp button, next to the sticky note, shows the
current stamp (👍 at first). Press it and the stamp follows the mouse: **each click or tap on the board puts one there**, until you stop. The
small arrow opens the 16 stamps; choosing one starts stamping with it, and this browser remembers it.

While stamping you can still move and zoom the view with two fingers, the wheel or the space key. **Enter** puts a stamp in the middle of what you
see, so it works without a mouse too. Press the button again, press **Esc** or pick another tool to stop. A stamp lies on top of what is there and is not attached
to it: with the selection tool you can move, copy and delete it, and **Undo** takes back one stamp at a time. Viewers have no stamp button, and
while a voting is open nobody can stamp.

### Connecting things

Hover a shape to see its connection points and drag from one to another shape to draw an arrow that stays attached when the shapes move.
Select exactly two shapes and a **Connect** button appears that joins them.

### Seeing each other

![Another person's cursor](images/06-presence.png)

Everybody on the board has a color. You see **their cursor with their name**, and their initials next to **Share** in the top bar (three at
most, then a number). Changes by different people are merged without conflicts, even when two people edit the same board at the same moment.

### Following and presenting

**Follow** somebody by clicking their initials in the top bar: your view shows what they see and moves with them, with a frame in their color
and the note **Following &lt;name&gt; — Esc to stop**. Press **Esc**, or pan or zoom yourself, to stop.

**Present** (owners and editors) takes everybody along. **Start presenting** in its menu makes everybody on the board follow your view, viewers
too. Anybody can step out with **Esc**, pan or zoom; a note **&lt;name&gt; is presenting** with **Follow presenter** brings them back. You end it
with **Stop presenting** (an owner can end anybody's presentation, and then start their own). **Bring everyone to me**
moves everybody's view to yours once, without following.

### When the connection is lost

If the connection to the board is lost, keep working: the status in the top bar says **Offline**, and after a few seconds a bar tells you that your changes
are **saved on this device** and sent when the connection is back. If you close or reload the tab in the meantime they are still there: open the board again
when you are online and they are sent. Where the browser does not let Elysion store anything (some private windows, blocked storage), the bar says instead
that your changes are **kept only while this tab stays open**: do not close or reload it, or leave the board, before the connection is back. The browser asks
before the tab is closed while such changes are waiting. When the connection is back the bar says how many changes were sent; two people who changed the same thing are merged
without a question. After five minutes the bar offers **Download a copy** of the board as a file, if you would rather keep one yourself. The copy on your device
is removed when you log out; on a shared computer, log out when you are done.

An image you add while the connection is down stays on your board and is uploaded when the connection is back; until then the others see a placeholder
in its place. The same happens when the upload fails for the moment while you are connected: Elysion says so and tries again. An image that is still
waiting is **saved on this device** too: if you reload or close the tab, open the board again on the same device when you are online, and the image is
there and is uploaded. It is removed from the device once it is uploaded, when you delete it and when you log out. Where the browser does not let Elysion
store anything, a waiting image is lost if you reload or close the tab before it is uploaded.

### When changes cannot be stored

Elysion may be connected and still unable to store the board. A bar then says **Changes to this board are not being stored at the moment.** What you and the
others draw still reaches everybody on the board, and storing is tried again by itself. Do not rely on the changes being kept until the bar says **Changes to
this board are stored again.** If you would rather have a copy of your own, export the board as a file.

### Light and dark

![The dark theme](images/16-dark.png)

Under **Theme** in your account menu (your name at the top right, on every page) choose **Light**, **Dark** or **System**. **System**, which is
marked as long as you have not chosen, follows your system setting, also while a page is open. **Light** and **Dark** are kept in your browser.
In the dark theme the canvas is darkened and sticky notes are drawn in the colors of the dark palette (a yellow note stays a yellow note, in a deep shade). The color a note has in the board does not change: everybody else sees it in their own theme.

### The shape library

![The shape library](images/14-library.png)

**Library** in the **Board** menu opens Excalidraw's library next to the canvas. It starts empty: select something on the board to add it, and click an item later to place it again, or press **Browse libraries** to install a public one.

## Sharing a board

![The share dialog](images/05-share.png)

**Share** (for the owner) opens a window with the tabs **Access**, **History** and, for a board, **Webhooks**. It opens on **Access**, which lists who has access. Start typing a **name or an e-mail address**: the people who have logged in to Elysion and match are listed (use the arrow keys and Enter, or click, to choose one). Choose a **role** and press **Add**. A full e-mail address that matches nobody can still be added if that person has logged in once:

| Role       | Can                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------ |
| **Owner**  | Everything, including sharing and deleting the board                                             |
| **Editor** | Change the board, use the timer and the voting, add templates                                    |
| **Viewer** | Look at the board, follow the others live and vote in a voting; the server refuses other changes |

**Invite with a link** (below the list) is for people who are not in Elysion yet or whose e-mail you do not have. Choose a role (Viewer or
Editor), how long the link works (1 hour to 30 days) and, if you like, how often it may be used, then **Create link** and **Copy** it. The
address is shown only once, right after it was made. Whoever opens it signs in, joins with the link's role (somebody who has a higher role
keeps it) and lands on the board. The list shows each active link with its expiry and how often it was used; **Revoke** ends it at once.
A room has the same section and gives access to all its boards.

A **room** can also be shared with a **group** (for example a department from your company's sign-in): in the room's **Members** window, search the **Groups** section by name, choose a group, give it a role and press **Add**. Everybody in the group gets that role on every board in the room. The window of a board that is in a room tells you who else has access through the room.

**History** (a tab of the window, for owners; not the [versions](#versions-and-the-history-panel) of the board) shows the last 20 changes of the board or room: who gave whom which role, who took access
away, which links were made, revoked or used. Open it to load it.

Change a role in the list, or **Remove** somebody. A person has to have logged in to Elysion once before they can be added. A new role also reaches somebody who has the board open, within about 15 seconds and without a reload: a message says what changed, and a viewer can no longer edit. For a whole team
use a room instead: its members have access to all its boards.

## Administration

People who administer the instance (they have the role `elysion-admin` at the identity provider) find **Administration** in the menu under their name. It shows names, numbers and roles, never what is on a board.

- **Overview:** how many people, groups, rooms and boards there are, and which identity provider people sign in with.
- **Users:** search by name or email; a name opens the rooms and boards the person has directly, with their roles.
- **Groups:** a _local_ group is made and kept here (**New group**, **Rename**, add and remove members). A _linked_ group belongs to the identity provider: **Link** a local group to a group of the provider by its id and its members then follow the provider as each person signs in; **Unlink** makes it local again and keeps the members. **Delete** says how many rooms lose the role the group gave them. If your operator switched on **Microsoft Graph** the page says when the groups were last read from the directory; a linked group then also shows the people **waiting for their first sign-in** (they join as soon as they sign in with that address).
- **Rooms:** name, owner and numbers; no board names.
- **Deactivate a person:** open them in **Users** and choose **Deactivate…**. They are refused everywhere from then on, are not offered when somebody is added,
  and stay in the member lists as _deactivated_. Elysion cannot switch the account off at the identity provider: do that there as well, otherwise the person can
  still sign in there. **Reactivate** brings everything back.
- **Hand over:** for a deactivated person who owns boards or rooms, **Hand over** gives all of them to somebody else, who becomes their owner; the person who left
  keeps nothing, and you get no role either.
- **Access tokens:** every personal access token of the instance, with owner, scopes and last use; **Revoke** ends one.
- **Webhooks:** webhooks that hear about every board (at most 10, see [webhooks](./webhooks.md)).
- **Audit:** who gave or took away access, newest first, with the person who did it. Click a board, room, group or person in a row to
  filter by it, or choose a time span. An entry holds ids, names, roles and counts, never what is on a board. Entries are kept for a year
  (`AUDIT_RETENTION_DAYS`).

Everybody else who types the address sees "You are not an administrator".

## Templates

![The templates menu](images/12-templates.png)

**Templates** (in the **Board** menu) puts a template on the board you have open: _Brainstorming_ (a topic in the middle), _Kanban_ (To do, Doing, Done),
_Retrospective_ (went well, to improve, actions), _Welcome to Elysion_ (short notes on how Elysion works).

Eight workshop templates bring the areas of a whole session, each in a frame of its own:

- _Big retrospective_: eight areas in 75 minutes (mood, past actions, collect, prioritize, causes, actions, feedback).
- _Sailboat retrospective_: wind, anchor, island and reefs, a retrospective in pictures, 60 minutes.
- _Backlog refinement_: understand, split and estimate stories until they are ready, 60 minutes.
- _Sprint planning_: goal, capacity, selection and plan for the next sprint, 90 minutes.
- _Story mapping_: from the users' journey to the first release, 120 minutes.
- _Project kickoff_: goal, roles, risks and the first steps of a project, 90 minutes.
- _Postmortem_: what happened, why, and what we change, without blame, 60 minutes.
- _Architecture workshop_: context, quality goals, options and a decision, 90 minutes.

On an empty board the template is added at once. On a board with content you are asked first, and nothing changes until you
answer:

- **Add beside** puts the template to the right of everything on the board and moves your view there. What was on the board
  and its agenda stay as they are.
- **Replace board** puts the template in the place of the content, for everyone on the board, and its agenda in the place of
  the board's agenda.
- **Cancel** (or Escape) changes nothing.

**Add beside** and **Replace board** are each one step of Undo for the elements on the board; Undo does not bring a replaced
agenda back. During an open voting both are refused.

A board made from a workshop template has its agenda, each item linked to its frame. A template added beside the content, or to
an empty board you have open, brings no agenda.

**Save board as template…** and **Save selection as template…** keep your own for later; they
show in this menu and in the **New board** form. Viewers do not see it.

## Export and import

![The export menu](images/13-export.png)

**Export** (in the **Board** menu) saves the board as a **PNG** or **SVG** image, a **PDF** document or an **Excalidraw file** (`.excalidraw`). With **Selection only**
(when something is selected) only that part is exported.

The **Options** below the formats are remembered in your browser: for a **PDF**, whether a board that has frames makes **one page per frame** (in the
order of the frames' names when they are numbered, like the pages of an imported PDF, otherwise from the top left to the bottom right; each page has
the frame's name as its title and as a bookmark) or puts the whole board on one page, the **page size** (the size of the content, A4 or Letter) and the
**orientation**; for every format the **colors** (as on the screen, light or dark), the **background** (off leaves it transparent) and, for a **PNG**,
the **scale** (1×, 2× or 3×). With **Selection only** and frames selected, only those frames become pages. Images on the board are part of the file.

**Import** (in the **Board** menu) takes into the board you have open an `.excalidraw` file (it replaces what is on the board, and asks first), a
PDF (below) or a CSV file of sticky notes (below).

### Export a room as one PDF

In a room's page, **Export room** makes one PDF of all the boards you can read in the room: for each board a title page with its name (and a note when it
is empty or could not be loaded), then its pages as the Export menu would make them (one per frame, with your remembered options). Each board is opened in
turn out of sight, so it takes a few seconds per board; the progress is shown and can be canceled. A room of more than 20 boards asks first and says
how long it may take.

### Bring a PDF onto the board

Choose a `.pdf` file with **Import**, or drop one on the board. A window shows the pages as small pictures: leave out the pages you do not need (all of
them are chosen at first, the first 50 of a longer PDF can be imported), choose how sharp they should be (1,600 pixels wide is a good size for a screen) and
click **Import**. Each page becomes a picture in a frame named **Page 1**, **Page 2**, and so on; the frames sit in a grid in the middle of what you see, the
others see them a moment later, and **Undo** takes all of them off again in one step. The PDF is read in your browser and never sent to a server; only the
pictures of the pages are stored. A PDF that is protected by a password, larger than 10 MB or not a PDF is refused with a message, and the progress of a long
PDF is shown per page and can be canceled.

### Import sticky notes from a CSV file

The CSV import brings sticky notes over. Choose a `.csv` file with **Import**: the sticky-note export of Miro or Mural, or a plain file with one column of text (one note per line). Every row
becomes a sticky note in a grid in the middle of what you see, colored like the file's color column (the nearest of the eight note colors; yellow when there is
none), and **Undo** takes all of them off again in one step. Nothing on the board is replaced, so nothing is asked first. A file has at most 500 notes; a file
whose header is neither export, or a file without notes, is refused with a message. The file is read in your browser.

## Versions and the History panel

Elysion keeps earlier states of a board, so you can go back. Open the **History** panel from the **Board** menu, or with **Alt+H**. It lists the versions grouped by day, newest first, each with a preview picture (without images), its name or kind, the time,
the author, the number of elements and the size.

- **Save version** (owners and editors) keeps the board as it is now, with a name of up to 120 characters if you like.
- Elysion also saves **automatic versions** while the board changes, at most about one an hour, and keeps a **Before restore** version every time somebody restores.
- A board keeps up to 100 saved versions. Of the automatic and Before restore versions it keeps the newest 50, and none older than 30 days.
- **Rename** (owners and editors, saved versions only) and **Delete** (owners) are on each entry.
- **Restore** (owners) puts the board back to a version, for everybody at once; the state before is kept as **Before restore**, and the others are
  told who restored what.
- **Open as new board** (everybody, viewers too) makes a new board of your own from a version, with its images, and leaves this one as it is.

Viewers can open the panel and look; they cannot save, rename, delete or restore.

## Running a workshop

The agenda, the timer and the voting are for the people who lead a session. Everybody on the board sees them; owners and editors start and end them, and everybody, viewers too, votes.

### The agenda

The **agenda** plans a workshop step by step and runs it. Open it with the **Agenda** button in the top bar or with **Alt+A**; it sits on the right, where the comments and the history do.

1. **Add** the steps: a title (up to 200 characters) and the planned minutes. Rename a step or change its minutes in place; reorder by dragging a
   step, with the arrow buttons, or with **Alt+Arrow Up** and **Alt+Arrow Down** on it; the **×** deletes it. The bottom line has the total and
   the planned end.
2. Select a **frame** on the board and press **Link to selected frame** on a step: the step names its frame (the small **×** unlinks it).
3. **Start** on a step makes it the current one for everybody (it is highlighted, and a screen reader announces it), starts the **timer** with its
   minutes and brings everybody to its frame once, as **Bring everyone to me** does: nobody follows you afterwards.
4. **Next** finishes the current step and starts the next one. When the time is up the agenda says so, but it does not move on by itself.
   Next to the planned minutes each step shows the time actually spent on it.

Viewers see the agenda and the current step, and change nothing. The agenda belongs to the board: it is saved with it and comes with a
**template** saved from it (a board made from the template starts with every step open and no time spent; adding a template to a board that
exists leaves that board's agenda as it is). **Agenda as the first page of a PDF** in the Export menu puts the steps with their planned and spent
times in front of a PDF (off by default).

### The timer

![The timer menu](images/07-timer-menu.png)

**Timer** opens a menu: pick 1, 2, 5, 10 or 15 minutes (or type a number) and press **Start**. The countdown shows in the top bar **for
everybody on the board**, and a short chime sounds when time is up (**Mute the end chime** if you do not want it).

![A running timer](images/08-timer-running.png)

While it runs the top bar has **pause** (and resume), **+1** to add a minute, **stop** (the red square) and the chime switch. The timer is
part of the board, so somebody who joins later or reloads sees the time that is left.

### Dot voting

![Starting a voting](images/09-voting-start.png)

1. **Voting** opens a form: a **name**, the **votes per person** (3, 5, 10 or your own number) and, if you want, **Show who voted for what in the result** (off: the result shows counts only). Press **Start**.

   **To vote on some elements only**, select them on the board, before you open the form or while it is open: the form says what the voting is
   about, "3 selected elements" or "Everything on the board". Hold Shift to select several, or drag a box around them. Lines, arrows and
   drawings take no votes and are not counted. With nothing selected, everything can be voted on. A voting can be about 500 elements at most.

2. While the voting is open, **click an element** (a sticky note, a shape) to give it a vote. Small dots at its corner are your own votes; click
   a dot to take that vote back. The button in the top bar and a hint above the toolbar say how many votes you have left.
   When the voting is about chosen elements, everybody sees these in a **bold frame** until it ends, and only they take votes.

   While the voting is open **nobody can change the board**, not even the person who started it: the drawing tools are disabled, and an import or
   a template is refused. Moving around, zooming, comments, the timer and the agenda work as always. A text you are typing when the voting starts
   is kept. When the voting ends, everybody who may edit can edit again.

   ![A voting that is open](images/10-voting-open.png)

3. The voting ends when the facilitator presses **End voting**, **or by itself when everybody who is on the board and may vote has used all their
   votes**.
4. The **results** open for everybody in a small window on the right: the elements that got votes, the most voted first, with the number of
   votes. Click a result to jump to the element. The window can be moved by its title and does not block the board.

   ![The results](images/11-voting-results.png)

   Owners and editors can **Clear results** (the second press confirms) or start **New voting…**. Somebody who joins afterwards opens the
   results with the **Results** button.

While a voting is open you only see **your own** votes, never anybody else's, and the server keeps the others' votes from you. The results show
counts, and names only when the voting was started as named. **Viewers vote too**; only owners and editors start, end and clear a voting.

## Comments

The **Comments** button in the toolbar (or the key **C**, when two elements are not selected to be connected) opens the comments on the right.
The button shows how many threads are open (not yet resolved), without opening the comments; the number changes when anybody on the board starts, resolves or reopens a thread.

1. Click an **element** or an empty spot of the board: the comment is attached to it. A comment on an element follows the element when it moves; a comment on a spot stays where it is.
2. Write the comment (up to 2,000 characters) and press **Comment**. Ctrl+Enter sends too. Type **@** to mention someone: the list offers the members of the board
   (the owner of the board sees all of them first, and everybody gets the people who commented before; after two letters the list also finds anybody who has signed in to Elysion by name or email). A mention is shown as the person's name. Nobody is notified yet.
3. A small marker with the number of messages sits on the element. Click it to open the thread, **reply**, and **Resolve** it when it is settled (**Reopen** brings it back).
   Open threads are listed first, resolved ones after them.
4. **Delete** removes one of your own messages; the owner of the board can delete any. A thread goes with its last message.

**Threads that mention you** carry an **@** mark in the list. When there is one, the button **Mentions me** appears above the threads, with the number of open threads that mention you. Press it to see only the threads that mention you, open and resolved; press it again to see all. It is off each time you open the comments, and it turns off by itself when you open a thread from its marker that it would hide.

**Viewers can comment** (it is the one thing they can do on a board). The comments belong to the board and are saved with it; they do not appear in a PNG, an SVG or an `.excalidraw` export, and **Ctrl+Z** does not undo them.
To put them in a PDF, choose **Comments in a PDF** in the Export menu: they are added as text pages at the end, the open threads first. The option is off by default.
Note that who wrote a message is a rule of the interface: it keeps people from deleting each other's messages, but anybody with access to the board's data could write as someone else.

## Access tokens and webhooks

To use Elysion from a script, open the menu under your name, **Access tokens**: give the token a name and the scopes it needs, choose how long
it works (7, 30 or 90 days, or a year), and copy it when it is made, because it is shown only once. **Revoke** ends it. A person has at most 50
active tokens. What a token can do is in [the public API](./api.md).

To be told when something happens on a board, its owner adds a **webhook** on the **Webhooks** tab of the **Share** window (a board has at
most 10). See [webhooks](./webhooks.md).

## Tips

- **Zoom to fit** (the last zoom button) when you are lost; the map at the bottom left shows where you are.
- **Duplicate** a board from its card to start the next session from the same layout.
- Use a **room** per team and put the team's boards in it, then add people once, to the room.
- Keep the **timer** and the **voting** for the session's leader; give everybody else the **Editor** role, and people who only follow, **Viewer**.
