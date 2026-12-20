import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nutritionStageOf, nutrientAmount, foodGroupServings, NUTRIENTS, FOOD_GROUPS, ENERGY_EXTRA, MEAL_PLAN } from '../public/js/nutrition.js';

const byId = (list, id) => list.find((x) => x.id === id);

test('nutritionStageOf follows the Japanese trimester split', () => {
  assert.equal(nutritionStageOf(null), null);
  assert.equal(nutritionStageOf(8), 'early');
  assert.equal(nutritionStageOf(15.9), 'early');
  assert.equal(nutritionStageOf(16), 'middle');
  assert.equal(nutritionStageOf(27), 'middle');
  assert.equal(nutritionStageOf(28), 'late');
  assert.equal(nutritionStageOf(41), 'late');
});

test('nutrientAmount adds the pregnancy extra for the stage', () => {
  assert.deepEqual(ENERGY_EXTRA, { early: 50, middle: 250, late: 450 });
  const protein = byId(NUTRIENTS, 'protein');
  assert.equal(nutrientAmount(protein, 'early').text, '50g');
  assert.equal(nutrientAmount(protein, 'late').text, '75g');
  assert.equal(nutrientAmount(protein, 'late').extraText, '+25');
  const iron = byId(NUTRIENTS, 'iron');
  assert.equal(nutrientAmount(iron, 'early').text, '8.5mg');
  assert.equal(nutrientAmount(iron, 'middle').text, '14.5mg');
  assert.equal(nutrientAmount(byId(NUTRIENTS, 'folate'), 'middle').text, '480µg');
  assert.equal(nutrientAmount(byId(NUTRIENTS, 'salt'), 'late').text, '6.5g未満');
  assert.equal(nutrientAmount(byId(NUTRIENTS, 'fiber'), 'early').text, '18g以上');
  assert.equal(nutrientAmount(byId(NUTRIENTS, 'calcium'), 'late').extraText, '');
});

test('foodGroupServings applies the balance guide additions', () => {
  assert.equal(foodGroupServings(byId(FOOD_GROUPS, 'staple'), 'early').text, '5〜7つ');
  assert.equal(foodGroupServings(byId(FOOD_GROUPS, 'staple'), 'late').text, '6〜8つ');
  assert.equal(foodGroupServings(byId(FOOD_GROUPS, 'main'), 'middle').text, '4〜6つ');
  assert.equal(foodGroupServings(byId(FOOD_GROUPS, 'dairy'), 'middle').text, '2つ');
  assert.equal(foodGroupServings(byId(FOOD_GROUPS, 'fruit'), 'middle').text, '3つ');
  assert.ok(MEAL_PLAN.every((m) => m.examples.length >= 2));
});
