import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { customerPlaceName, customerRoute, updateHeadline } from '@mercon/shared-types';

// Lazin, 11 Nov (#9164): the customer's message must not say "Customer-app screenshots".
describe('customer update headline', () => {
  it('a checked screenshot on a load stop reads "Vehicle departed from <city>"', () => {
    assert.equal(updateHeadline({ stage: 'log', stop: { name: 'Riyadh load 2', type: 'Pickup' } }), 'Vehicle departed from Riyadh');
  });
  it('on an offload stop reads "Vehicle reached <city>", never "Offloaded"', () => {
    assert.equal(updateHeadline({ stage: 'log', stop: { name: 'Riyadh offload 1', type: 'Dropoff' } }), 'Vehicle reached Riyadh');
  });
  it('a send not on a stop yet says where the phone was', () => {
    assert.equal(updateHeadline({ stage: 'log', stop: null, place: 'Riyadh' }), 'Trip update near Riyadh');
    assert.equal(updateHeadline({ stage: 'log', stop: null }), 'Trip update');
  });
  it('photo stages keep their phrase', () => {
    assert.equal(updateHeadline({ stage: 'delivered', stop: { name: 'Jeddah', type: 'Dropoff' } }), 'Delivered at Jeddah');
    assert.equal(updateHeadline({ stage: 'delay', stop: null }), 'Delay reported');
  });
  it('never contains the office wording', () => {
    for (const type of ['Pickup', 'Dropoff', 'Intermediate']) {
      assert.doesNotMatch(updateHeadline({ stage: 'log', stop: { name: 'Taif', type } }), /customer-app|screenshot/i);
    }
  });
  it('place names lose the office numbering, other names stay', () => {
    assert.equal(customerPlaceName('Riyadh load 12'), 'Riyadh');
    assert.equal(customerPlaceName('Khamis Mushait'), 'Khamis Mushait');
    assert.equal(customerPlaceName('load 1'), 'load 1');
  });
  it('the route reads as cities, repeats folded', () => {
    assert.equal(customerRoute('Riyadh load 1 → Riyadh offload 1'), 'Riyadh');
    assert.equal(customerRoute('Jeddah → Makkah → Taif'), 'Jeddah → Makkah → Taif');
    assert.equal(customerRoute(null), null);
  });
});
