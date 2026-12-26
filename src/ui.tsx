import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, useParams } from 'react-router';

import { session_regex } from 'server/types';

import { Stats } from 'components/account/Stats';
import { History, GameHistory } from 'components/account/History';
import { WithAccount } from 'components/zpy/WithAccount';
import { Home } from 'components/zpy/Home';
import { Game } from 'components/zpy/Game';


const game_id_regex = new RegExp(`^${session_regex.source}$`, 'i');

function GamePage() {
  const { game_id } = useParams();
  if (!game_id_regex.test(game_id)) return null;

  return <WithAccount>
    {({account, google}) =>
      <Game
        path="zpy"
        id={game_id}
        nick={account.nick}
        can_sign_in={google && account.guest}
      />
    }
  </WithAccount>;
}

createRoot(document.getElementById("zpy")).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<Home/>} />
      <Route path="/zpy/:game_id" element={<GamePage/>} />
      <Route path="/stats" element={<Stats/>} />
      <Route path="/history" element={<History/>} />
      <Route path="/history/:game_id" element={<GameHistory/>} />
    </Routes>
  </BrowserRouter>
);
