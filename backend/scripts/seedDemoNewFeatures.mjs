// Adds the newer features to the made-up demo business, through the app's own services, so every screen has
// something to show: a changed rent cycle, an advance for a chosen month, a fixed payment, a quick move-in, an
// uploaded QR picture and a resident who was shifted to another bed. Everything here is made up.
// Called from seedLocalDemo.mjs, after the residents, leads and bookings exist.

const nextMonth = (today) => {
  const [year, month] = today.split('-').map(Number)
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7)
}

export const seedNewFeatures = async ({ M, from, owner, managers, properties, residents, today, addDays, png, failures }) => {
  const step = async (name, work) => {
    try { await work() } catch (error) { failures.push(`${name}: ${error.message}`) }
  }
  const free = async (propertyId) => {
    for (const bed of await M.Bed.find({ property: propertyId, status: 'AVAILABLE', deletedAt: null }).sort({ createdAt: 1 })) {
      if (!(await M.Booking.exists({ bed: bed._id, status: { $in: ['PENDING', 'CONFIRMED'] } }))) return bed
    }
    return null
  }

  // A resident whose rent cycle starts on the 12th, at a slightly higher rent.
  await step('rent cycle', async () => {
    const { saveTenantRentPlan } = await from('services/rentPlanEditService.js')
    const plan = await M.RentPlan.findOne({ tenant: residents[1].tenant._id, status: 'ACTIVE' })
    await saveTenantRentPlan({ user: owner, tenantId: residents[1].tenant._id, monthlyRent: plan.monthlyRent + 500, dueDay: 12 })
  })

  // Rent paid early, for next month onwards.
  await step('advance for a month', async () => {
    const { takeAdvance } = await from('services/advanceService.js')
    await takeAdvance({ user: managers[0], data: { tenantId: residents[2].tenant._id, amount: 17000, method: 'CASH', forMonth: nextMonth(today), note: 'Paid two months ahead' } })
  })

  // A payment that was written down on the wrong day, then fixed.
  await step('fixed payment', async () => {
    const { correctPayment } = await from('services/paymentCorrectionService.js')
    const payment = await M.Payment.findOne({ property: { $in: properties.map((p) => p._id) }, method: 'CASH', status: 'VERIFIED', advance: null }).sort({ paymentDate: -1 })
    if (!payment) throw new Error('no cash payment to fix')
    const day = new Date(payment.paymentDate).toISOString().slice(0, 10)
    await correctPayment({ user: owner, paymentId: payment._id, data: { paymentDate: addDays(day, -1) > today ? today : addDays(day, -1) } })
  })

  // Someone moved in quickly, with the ID and agreement details to be added later.
  await step('quick move-in', async () => {
    const { createBooking } = await from('services/bookingService.js')
    const { moveIn } = await from('services/moveInService.js')
    const bed = await free(properties[0]._id)
    if (!bed) throw new Error('no free bed')
    const booking = await createBooking({ user: owner, data: { propertyId: properties[0]._id, name: 'Quick Guest', phone: '7000080001', expectedMoveInDate: today, bedId: bed._id } })
    await moveIn({ user: owner, bookingId: booking._id, data: { bedId: bed._id, moveInDate: today, monthlyRent: 8500, dueDay: 5, firstMonthRent: 8500, depositAmount: 0, skipDetails: true } })
  })

  // The owner's own QR picture (a made-up pattern, not a real code).
  await step('QR picture', async () => {
    const cell = 9
    const picture = png(21 * cell, 21 * cell, (x, y) => {
      const [cx, cy] = [Math.floor(x / cell), Math.floor(y / cell)]
      const corner = (cx < 7 && cy < 7) || (cx > 13 && cy < 7) || (cx < 7 && cy > 13)
      const dark = corner ? !(cx % 6 === 1 || cx % 6 === 5 || cy % 6 === 1 || cy % 6 === 5) || (cx % 6 > 1 && cx % 6 < 5 && cy % 6 > 1 && cy % 6 < 5) : (cx * 7 + cy * 13 + cx * cy) % 3 === 0
      return dark ? [20, 24, 48] : [255, 255, 255]
    })
    await M.PaymentSettings.updateOne({ property: properties[0]._id }, { $set: { qrImageData: `data:image/png;base64,${picture.toString('base64')}` } })
  })

  // A resident moved to another bed in the same property.
  await step('shifted resident', async () => {
    const { shiftAllocation } = await from('services/allocationService.js')
    const mine = residents.find((r, i) => i > 5 && r.tenant.status === 'ACTIVE' && r.property._id.equals(properties[1]._id))
    const bed = await free(properties[1]._id)
    if (!mine || !bed) throw new Error('nobody to shift or no free bed')
    await shiftAllocation({ user: owner, tenantId: mine.tenant._id, toBedId: bed._id, note: 'Moved to a quieter room' })
  })
}
