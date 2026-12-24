# Codebase map

The map shows a project as its working parts and how they connect: whole systems first, then what they are made of, down to small things like a retry timer. Zoom in to go deeper, and add, remove, move, or reconnect parts at any level. Each project has one map. What you send from it starts a new thread, or goes to the thread it follows up on.

## Open the map

Click **Open map** beside **New thread** at the top of the sidebar. With more than one project, pick one, or `Shift`-click for the current project. For a specific project, hover it in the sidebar's **Projects** menu, or its folder in the [boring sidebar](./thread-sidebar.md#group-threads-by-project-beta), and click its map button. From the command palette, run **Open map of...**.

From a thread, choose **Map** in its header, press `mod+alt+m`, or run **Switch between chat and map** from the command palette. Every thread of a project opens the same map, and **Chat** takes you back to the thread you came from.

The first time, click **Draw the systems**. An agent reads the project and draws its parts. This can take a few minutes and uses your subscription like any other agent run. The result is saved for the project on its environment, so you only do this once per project. From then on, threads [keep it up to date](#how-the-map-stays-up-to-date).

The agent first draws the whole project, then goes back for code it left out and divides parts that hold too much. After that it writes down how each part works. A larger project takes many runs. You can look around as soon as the parts appear, and explanations fill in as they are written.

Choose the model and its reasoning effort in **Settings → Threads → Codebase map model**. A stronger model or more effort finds clearer parts but takes longer and uses more of your subscription. Until you choose one, the map uses the review guide model. It has to be a coding agent, not a [text generator](./text-generation.md).

## Move around

- **Zoom in**: Pinch, turn the mouse wheel, or double-click a box. A box fades open into what it contains as it grows.
- **Zoom out**: Do the reverse, press `Escape`, or click a level in the path above the map.
- **Pan**: Drag the background, or scroll with two fingers.
- **Keyboard**: Arrow keys select a neighbor, `Enter` goes in, `Escape` goes out, and `+` / `-` zoom.
- **Find**: Search for a part or file by name to go straight to it.

Each box says what it does. Click one to see what it uses and what uses it. This shows in the thread details card, below the project's actions, branch, and changes. With the card closed, only the selected part shows. Click an arrow to see what the connection is for. If a part holds a lot of code but nothing smaller to look at, choose **Show smaller parts** (it can be in the **More actions** menu) to have an agent split it up.

Files that belong to no part are under **Everything else**. Boxes with uncommitted changes are marked.

## Read how a part works

Open a part that has no smaller parts inside to read how it works, step by step. Steps quote the few lines of code that matter most. Click the file name above a quote to open the file at that line beside the map. For a part that has smaller parts inside, the explanation is in the thread details card.

Click **Show code** in the part's title to see all of its code on the map, and **How it works** or `Escape` to go back to the explanation.

While you read, scrolling moves through the text. Pinch or press `Escape` to zoom out.

In a map drawn before explanations were added, open any part and click **Explain how it works**. An agent then explains every part that has no explanation yet, starting with that one.

An agent writes the explanations, so check the code before you rely on a detail.

## Ask for something

Click a box to add it to the message below the map, then write what you want. Click more boxes to add more of them. Click a selected box again, or delete it from the message, to take it out. With the keyboard, press `Space` on the selected box.

Sending starts a new thread in the project, with the model, permissions, and workspace set in the composer. The map stays open, so you can ask for something else right away; click the new thread on the map, or **Open** in the notification, to go to it. The agent gets the name, purpose, and files of each box you added. Double-clicking to zoom in adds nothing.

## Follow up on a thread

Every thread you start from the map stays on it until you archive it. A thread appears on the boxes its messages were about, with a dot for its status. Click it to open the thread. Threads that are about no box in particular are on the app itself, and the details of a box list all threads in it that are not settled.

When a message continues what one of these threads is doing, such as "make that button blue instead", it goes to that thread and the map stays open. If the agent is working, it gets the message right away where its provider allows that. The thread keeps its own model and permissions. A separate request starts a new thread, even if it is about the same box.

The [text generation model](./text-generation.md) makes this choice, which adds a few seconds to sending once the map has threads. To be sure of a new thread, say so in the message. To be sure of an existing one, open it and write there.

## Change how the app is built

Sketch the change on the map, then have the agent build it. Nothing in your code changes until you click **Build**.

- **Add**: Click **Add** on a box, or drag from a box's edge to an empty spot. Name the part and say what it should do.
- **Connect**: Drag from the edge of one box to another. Say what the first does with the second, such as "saves orders in".
- **Reconnect**: Click an arrow and drag either end to a different box.
- **Remove**: Select a box or arrow and press `Delete`.
- **Move**: Drag a box into another one.

`mod+z` takes back the last change. The bar at the bottom lists all of them, and **Discard** clears the sketch.

**Build** always starts a new thread, which builds the sketch, using the model and permissions set in the composer. Anything you wrote in the message goes with it. Once the agent has finished, the map updates to match the code. If the agent is interrupted, your sketch is kept so you can build again.

Each project has one sketch, stored on the device you made it on.

## Edit code yourself

Open a part, click **Show code**, then zoom in to a file, function, or section and click **Edit**. Edits save on their own, as they do in [workspace files](./diffs.md#workspace-files). While you edit, the map stays put and scrolling moves through the code. Until then, scrolling over code moves the map. Click **Done**, click outside the code, or zoom out to save and move around the map again.

## How the map stays up to date

When an agent finishes a turn that changed files, in any thread of the project, the map takes in what it changed: new parts and connections appear, and the ones it removed go away. Explanations that no longer match the code are rewritten. The rest of the map stays as it is. This also happens while the map is closed, and when you rewind a thread and its files.

Each update is a short agent run with the **Codebase map model**, plus more runs if explanations have to be written, so it uses your subscription. Threads that finish close together share a run. A project whose map was never drawn is left alone.

New parts from a thread in its own worktree show up once its files are in the project's folder.

Use **Draw the systems again** in the map's header to start over. You need it after large changes made outside T3 Code, if T3 Code was closed before an update finished, and in projects without Git, where the map cannot tell what a thread changed.
