/*
 * quick emoji for players to send each other
 *
 * they're sent from a picker in the sidebar or with the number keys, and pop
 * up over the sender's avatar
 */
import * as React from 'react'

import * as P from 'protocol/protocol'


// in order of their number keys
const reactions: [P.Reaction, string][] = [
  ['huh', '❓'],
  ['laugh', '😂'],
  ['sad', '😭'],
  ['angry', '😡'],
  ['wow', '😱'],
  ['nice', '👍'],
  ['sorry', '🙏'],
  ['hurry', '⏰'],
];
const emoji = new Map(reactions);

export class ReactionPicker extends React.Component<
  ReactionPicker.Props,
  ReactionPicker.State
> {
  constructor(props: ReactionPicker.Props) {
    super(props);

    this.onKeyDown = this.onKeyDown.bind(this);
    this.onToggle = this.onToggle.bind(this);

    this.state = {open: false};
  }

  componentDidMount() {
    window.addEventListener('keydown', this.onKeyDown);
  }
  componentWillUnmount() {
    window.removeEventListener('keydown', this.onKeyDown);
  }

  onKeyDown(ev: KeyboardEvent) {
    if (ev.defaultPrevented || ev.repeat) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

    // don't react when people are typing, e.g., their name
    if (ev.target instanceof Element &&
        ev.target.closest('input, select, textarea')) {
      return;
    }

    if (ev.key === 'Escape') {
      this.setState({open: false});
      return;
    }
    if (!/^[1-9]$/.test(ev.key)) return;

    const choice = reactions[+ev.key - 1];
    if (choice !== undefined) this.send(choice[0]);
  }

  onToggle() {
    this.setState((state, props) => ({open: !state.open}));
  }

  send(reaction: P.Reaction) {
    this.props.onReact(reaction);
    this.setState({open: false});
  }

  render() {
    const {open} = this.state;

    return <div className="page-wrapper reaction-wrapper">
      <div
        className="reaction-toggle"
        aria-label="react"
        // the tooltip would cover up the picker
        data-balloon-pos={open ? undefined : 'left'}
        onClick={this.onToggle}
      >
        😀
      </div>
      {open && <div className="reaction-picker">
        {reactions.map(([reaction, symbol], i) =>
          <button
            key={reaction}
            aria-label={reaction}
            data-balloon-pos="down"
            onClick={() => this.send(reaction)}
          >
            {symbol}
            <kbd>{i + 1}</kbd>
          </button>
        )}
      </div>}
    </div>;
  }
}

export namespace ReactionPicker {

export type Props = {
  onReact: (reaction: P.Reaction) => void;
};

export type State = {
  open: boolean;
};

}

/*
 * a reaction that's being shown; `id` tells apart repeats of the same one
 */
export type ActiveReaction = {
  id: number;
  reaction: P.Reaction;
};

export function ReactionBubble(props: {active: null | ActiveReaction}) {
  if (props.active === null) return null;
  const {id, reaction} = props.active;

  return <div
    key={id} // restart the animation
    className="reaction-bubble"
    role="img"
    aria-label={reaction}
  >
    {emoji.get(reaction)}
  </div>;
}
