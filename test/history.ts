import { Rank } from 'lib/zpy/cards'
import { progress } from 'server/history'

import {describe, it} from 'node:test'
import {expect} from 'chai'

describe('progress', () => {
  it('goes up by one for every rank climbed', () => {
    expect(progress({rank: 2, start: 2})).to.equal(0);
    expect(progress({rank: 5, start: 2})).to.equal(3);
    expect(progress({rank: Rank.A, start: 2})).to.equal(12);
    expect(progress({rank: Rank.B, start: 2})).to.equal(13);
    // the next lap starts at 3
    expect(progress({rank: 3, start: 3})).to.equal(14);
    expect(progress({rank: Rank.B, start: 3})).to.equal(26);
    expect(progress({rank: 4, start: 4})).to.equal(27);
  });
});
