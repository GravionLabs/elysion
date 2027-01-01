import type { IntroductionStep } from './introduction-flow';

/** The introduction in its order. A new step is an entry here; the flow and the card know none by name. */
export const INTRODUCTION_STEPS: readonly IntroductionStep[] = [
  {
    id: 'add-note',
    title: $localize`:@@introduction.addNote.title:Add a sticky note`,
    text: $localize`:@@introduction.addNote.text:Choose Sticky note in the toolbar, or press N.`,
    control: 'sticky',
    goals: [{ kind: 'note-added' }],
  },
  {
    id: 'edit-text',
    title: $localize`:@@introduction.editText.title:Change its text`,
    text: $localize`:@@introduction.editText.text:Double-click the note, type something and click beside the note.`,
    control: null,
    goals: [{ kind: 'text-edited' }],
  },
  {
    id: 'move',
    title: $localize`:@@introduction.move.title:Move the note and the view`,
    text: $localize`:@@introduction.move.text:Drag the note to another place. Then scroll over the board, or use the zoom buttons.`,
    control: 'zoom',
    goals: [
      {
        kind: 'element-moved',
        label: $localize`:@@introduction.move.note:Note moved`,
      },
      {
        kind: 'view-moved',
        label: $localize`:@@introduction.move.view:View moved`,
      },
    ],
  },
  {
    id: 'connect',
    title: $localize`:@@introduction.connect.title:Connect two notes`,
    text: $localize`:@@introduction.connect.text:Click one note, then another one with Shift held, and choose Connect in the toolbar. Or drag from a dot at the edge of a note to another note.`,
    control: 'connect',
    goals: [{ kind: 'connected' }],
  },
  {
    id: 'timer',
    title: $localize`:@@introduction.timer.title:Start a timer`,
    text: $localize`:@@introduction.timer.text:Choose Timer in the bar at the top, pick a length and press Start.`,
    control: 'timer',
    goals: [],
    waitsForTimer: true,
  },
  {
    id: 'share',
    title: $localize`:@@introduction.share.title:Invite others`,
    text: $localize`:@@introduction.share.text:With Share in the bar at the top you let others work on this board with you.`,
    control: 'share',
    goals: [],
    needsShare: true,
  },
];
