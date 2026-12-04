import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPublicAccountReason } from '../server/src/discovery/http.mjs';
import { sameArtistName } from '../server/src/discovery/global-search.mjs';

const og = s => `<html><meta property="og:description" content="${s}"></html>`;

test('nome de artista: só nome igual conta como o mesmo artista (sem "um contém o outro")', () => {
  assert.equal(sameArtistName('Jão', 'jao'), true);
  assert.equal(sameArtistName('Bruno & Marrone', 'Bruno e Marrone'), true);
  assert.equal(sameArtistName('Zé Neto & Cristiano', 'Ze Neto e Cristiano'), true);
  assert.equal(sameArtistName('Adriana Varejão', 'Jão'), false);
  assert.equal(sameArtistName('Felipe Neto', 'Teto'), false);
  assert.equal(sameArtistName('Gustavo Mioto', 'Gustavo'), false);
  assert.equal(sameArtistName('', ''), false);
});

test('coleta recusa conta vazia, inexistente ou gerada automaticamente', () => {
  assert.match(emptyPublicAccountReason('Instagram', og('738 seguidores, seguindo 1, 0 posts &#x2014; Veja as fotos')), /sem nenhuma publicação/);
  assert.equal(emptyPublicAccountReason('Instagram', og('9M seguidores, seguindo 1,555, 5,633 posts')), null);
  assert.equal(emptyPublicAccountReason('Instagram', '<html>login</html>'), null, 'página bloqueada não conclui nada');

  assert.match(emptyPublicAccountReason('TikTok', og('@afonsopadilha 17 Followers, 0 Following, 0 Likes - Watch awesome short videos created by user986721')), /gerado automaticamente/);
  assert.match(emptyPublicAccountReason('TikTok', og('Watch, follow, and discover more trending content.')), /inexistente/);
  assert.match(emptyPublicAccountReason('TikTok', og('@x 300 Followers, 2 Following, 0 Likes - created by Fulano')), /sem curtidas/);
  assert.equal(emptyPublicAccountReason('TikTok', og('@gustavopmioto 3.5m Followers, 64 Following, 45.0m Likes - Watch awesome short videos created by Gus')), null);
});
