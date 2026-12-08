import mongoose from 'mongoose'

const paymentSettingsSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },

    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Property',
      required: true,
    },

    upiId: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },

    accountName: {
      type: String,
      trim: true,
      maxlength: 150,
      default: null,
    },

    // The bank account residents can pay into. Typed by the owner; never written to logs.
    accountHolderName: { type: String, trim: true, maxlength: 100, default: null },
    accountNumber: { type: String, trim: true, maxlength: 18, default: null },
    ifsc: { type: String, trim: true, uppercase: true, maxlength: 11, default: null },
    bankName: { type: String, trim: true, maxlength: 100, default: null },

    qrImageUrl: {
      type: String,
      trim: true,
      default: null,
    },

    // An uploaded QR picture (PNG, JPG or WEBP, up to 400 KB) as a data URL. Only asked for by name.
    qrImageData: {
      type: String,
      default: null,
      select: false,
      maxlength: 560000,
    },

    qrImagePublicId: {
      type: String,
      trim: true,
      default: null,
    },

    paymentInstructions: {
      type: String,
      trim: true,
      maxlength: 500,
      default: 'Pay the company directly, then enter the transaction reference.',
    },

    isEnabled: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
)

paymentSettingsSchema.index(
  {
    property: 1,
  },
  {
    unique: true,
  }
)

paymentSettingsSchema.index({
  organization: 1,
  property: 1,
})

const PaymentSettings = mongoose.model(
  'PaymentSettings',
  paymentSettingsSchema
)

export default PaymentSettings