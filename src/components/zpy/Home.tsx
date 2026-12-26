/*
 * ZPY homepage: set username and create games
 */
import * as React from "react"
import { Navigate } from 'react-router';

import { GameId } from 'server/server'

import { AccountBar } from 'components/account/AccountBar'

import * as api from 'utils/api'

import 'styles/zpy/home.scss'


export class Home extends React.Component<{}, Home.State> {
  constructor(props: {}) {
    super(props);

    this.state = {
      pending: false,
      game_id: null,
      me: null,
    };
  }

  async componentDidMount() {
    this.setState({me: await api.get<api.Me>('/api/me')});
  }

  renderNewGameButton() {
    if (this.state.pending) {
      return <div className="create-game waiting">waiting...</div>;
    }

    return <div
      className="create-game"
      onClick={async () => {
        await api.ensure_account();
        const response = await api.post('/api/new_game');
        const game_id = await response.text();
        this.setState((state, props) => ({...state, game_id}));
      }}
    >
      new game
    </div>;
  }

  render() {
    if (this.state.game_id !== null) {
      return <Navigate to={`/zpy/${this.state.game_id}`} />;
    }
    return <div className="home">
      {this.state.me !== null && <AccountBar me={this.state.me} />}
      <div className="logo">
        <img
          className="tractor-icon"
          src="/static/png/icons/tractor.png"
        />
      </div>
      <div className="main">
        <p>click here to create a game:</p>
        {this.renderNewGameButton()}
        <p>you can share the URL of the game to invite friends</p>
      </div>
      <div className="about">
        <p>
          ZPY is an online implementation of the Chinese playing card game
          "zhao peng you", a.k.a. "找朋友", "finding friends", "拖拉机", or
          "tractor".  it is the fluid partnership variant of the game
          outlined <a href="https://en.wikipedia.org/wiki/Sheng_ji">here</a>.
        </p>
        <p>
          ZPY was made by max wang.  you can contribute to ZPY
          on <a href="https://github.com/mxw/zpy">github</a>, and you can
          support it with capitalism coins
          on <a href="https://ko-fi.com/mxawng">ko-fi</a>.
        </p>
        <p>
          ZPY is under active development, so expect infrequent disruptions as
          issues are fixed.
        </p>
      </div>
    </div>;
  }
}

export namespace Home {

export type State = {
  pending: boolean;
  game_id: null | GameId;
  me: null | api.Me;
};

}
