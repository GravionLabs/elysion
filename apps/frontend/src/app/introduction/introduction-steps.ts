import type { IntroductionStep, VotingPart } from './introduction-flow';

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
    text: $localize`:@@introduction.connect.text:Click one note, then another one with Shift held, and choose Connect in the toolbar. Or drag from a dot at the edge of a note to another note. With fewer than two notes on the board, add another one first: press N.`,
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
    id: 'voting',
    title: $localize`:@@introduction.voting.title:Try a voting`,
    text: $localize`:@@introduction.voting.text:In a voting everybody on the board clicks what they like best.`,
    control: 'voting',
    goals: [],
    waitsForVoting: true,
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

/** The parts of the voting step: what the list calls each, and what to do when it is next. */
export const VOTING_PART_TEXTS: Readonly<Record<VotingPart, { label: string; text: string }>> = {
  select: {
    label: $localize`:@@introduction.voting.select:Select notes`,
    text: $localize`:@@introduction.voting.select.text:Click a note, then another one with Shift held.`,
  },
  start: {
    label: $localize`:@@introduction.voting.start:Start the voting`,
    text: $localize`:@@introduction.voting.start.text:Choose Voting in the bar at the top and press Start.`,
  },
  vote: {
    label: $localize`:@@introduction.voting.vote:Give a vote`,
    text: $localize`:@@introduction.voting.vote.text:Click one of the framed notes to vote for it.`,
  },
  end: {
    label: $localize`:@@introduction.voting.end:End the voting`,
    text: $localize`:@@introduction.voting.end.text:Choose Voting again and press End voting. It also ends by itself when everybody has used all their votes.`,
  },
};
