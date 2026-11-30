import assert from 'node:assert/strict';
import {test} from 'node:test';
import {choosePassages} from '../reviewer/extension/ask/contract.mjs';
import {relatedPassage} from '../reviewer/extension/ask/search.mjs';

const online = {
  id: 3, section: 'Applying online',
  text: 'If you do not have a registered Senior Clipper card, upload a copy or photo of a proof of age document.'
};
const mail = {
  id: 1, section: 'Applying by mail',
  text: 'Mail a photocopy of your document together with your application.'
};
const rows = [mail, online];

test('the word search keeps the original row of the related passage', () => {
  const question = "I don't have a registered Senior Clipper card. What do I upload if I apply online?";
  assert.equal(relatedPassage(question, rows), online);
});

test('unmatched or stop-word questions cannot turn preview candidates into lexical evidence', () => {
  for (const question of ['Snowfall?', 'What is it?']) {
    assert.equal(relatedPassage(question, rows), null);
    // Semantic questions may still be asked through the separate Firebase consent flow.
    assert.ok(choosePassages(question, rows).length > 0);
  }
  assert.equal(relatedPassage('upload', []), null);
});
