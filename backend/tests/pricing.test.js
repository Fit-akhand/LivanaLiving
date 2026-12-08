import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { bookingPriceChanges, cleanFacilities, effectiveOffer, offerChange, publicOffer } from '../src/utils/pricing.js'
import { assertLocalDatabase, checkOwner } from '../src/setup/livanaSetup.js'
import { PROPERTIES, SHARING } from '../src/setup/livanaProperties.js'

const property = { offer: { monthlyPrice: 15000, deposit: 15000, facilities: ['Food', 'Laundry'] } }

describe('prices and facilities', () => {
  it('uses the property price unless the room has its own', () => {
    assert.equal(effectiveOffer(property, { offer: {} }).monthlyPrice, 15000)
    const own = effectiveOffer(property, { offer: { monthlyPrice: 18000, facilities: ['Food', 'AC'] } })
    assert.deepEqual([own.monthlyPrice, own.priceSource, own.deposit, own.depositSource], [18000, 'ROOM', 15000, 'PROPERTY'])
    assert.deepEqual(own.facilities, ['Food', 'AC'])
  })

  it('never invents a price, deposit or facility', () => {
    const none = effectiveOffer({ offer: {} }, { offer: { monthlyPrice: 0 } })
    assert.deepEqual([none.monthlyPrice, none.deposit, none.facilities], [null, null, []])
    assert.deepEqual(publicOffer({}, [{ type: 'DOUBLE' }]).price, { min: null, max: null, missing: true })
  })

  it('keeps a deposit of zero as a real answer', () => {
    assert.equal(effectiveOffer(property, { offer: { deposit: 0 } }).deposit, 0)
  })

  it('tidies the facility list', () => {
    assert.deepEqual(cleanFacilities([' Wi-Fi ', 'wi-fi', '', null, 'Rooftop   garden']), ['Wi-Fi', 'Rooftop garden'])
  })

  it('summarises a property for the public page', () => {
    const offer = publicOffer(property, [
      { type: 'DOUBLE', offer: {} },
      { type: 'DOUBLE', offer: { monthlyPrice: 17000, facilities: ['Food', 'Laundry', 'AC'] } },
    ])
    assert.deepEqual(offer.price, { min: 15000, max: 17000, missing: false })
    assert.deepEqual(offer.byType.DOUBLE, offer.price)
    assert.deepEqual(offer.facilities, ['Food', 'Laundry'])
    assert.deepEqual(offer.someRooms, ['AC'])
  })

  it('marks that some rooms have no price', () => {
    const offer = publicOffer({ offer: {} }, [{ type: 'DOUBLE', offer: { monthlyPrice: 14000 } }, { type: 'DOUBLE', offer: {} }])
    assert.deepEqual(offer.price, { min: 14000, max: 14000, missing: true })
  })

  it('records a change only when something changed', () => {
    assert.equal(offerChange(property.offer, { ...property.offer }), null)
    assert.equal(offerChange(property.offer, { ...property.offer, monthlyPrice: 16000 }).after.monthlyPrice, 16000)
  })

  it('records an agreed rent that differs from the listed price or the earlier one', () => {
    const listed = { listPrice: 15000, listDeposit: null }
    assert.deepEqual(bookingPriceChanges({ agreed: { monthlyRent: 15000, depositAmount: 5000 }, listed, stage: 'BOOKING' }), [])
    const [change] = bookingPriceChanges({ agreed: { monthlyRent: 14000 }, listed, stage: 'BOOKING', by: { name: 'Meena' } })
    assert.deepEqual([change.field, change.from, change.to, change.listed, change.byName], ['monthlyRent', 15000, 14000, 15000, 'Meena'])
    const later = bookingPriceChanges({ previous: { monthlyRent: 14000 }, agreed: { monthlyRent: 14500 }, listed, stage: 'EDIT' })
    assert.deepEqual([later[0].from, later[0].to], [14000, 14500])
  })
})

describe('property setup script', () => {
  it('plans 3 properties, 33 twin rooms and 66 beds', () => {
    assert.deepEqual(PROPERTIES.map((p) => p.rooms.length), [11, 12, 10])
    assert.equal(PROPERTIES.reduce((n, p) => n + p.rooms.length, 0) * SHARING.beds.length, 66)
    for (const p of PROPERTIES) {
      assert.equal(new Set(p.rooms.map((r) => r.roomNumber)).size, p.rooms.length, p.name)
      assert.match(p.pincode, /^\d{6}$/)
    }
  })

  it('runs only against a Livana database on this computer', () => {
    assert.doesNotThrow(() => assertLocalDatabase('mongodb://127.0.0.1:27019/livana_living_local?directConnection=true'))
    for (const uri of [
      'mongodb+srv://u:p@cluster.example.net/livana_living',
      'mongodb://db.example.com:27017/livana_living',
      'mongodb://127.0.0.1:27017,db.example.com:27017/livana_living',
      'mongodb://127.0.0.1:27017/another_app',
      '',
    ]) assert.throws(() => assertLocalDatabase(uri), /Refusing/, uri)
  })

  it('asks for the owner’s details', () => {
    assert.equal(checkOwner({ name: 'Test Owner', phone: '9000000001', email: 'owner@livana.test', password: 'long-enough-pass' }).length, 0)
    assert.equal(checkOwner({ name: '', phone: '123', email: 'x', password: 'short' }).length, 4)
  })
})
