import express from 'express'

import {
  createProperty,
  getProperties,
  getPropertyById,
  updateProperty,
  deactivateProperty,
} from '../controllers/propertyController.js'

import {
  createPropertySchema,
  updatePropertySchema,
} from '../validators/propertyValidator.js'

import { protect } from '../middlewares/authMiddleware.js'
import { handle } from '../utils/http.js'
import { getPropertyCards } from '../services/peopleCardService.js'

import { authorizeRoles } from '../middlewares/roleMiddleware.js'

import { validate } from '../middlewares/validateMiddleware.js'

const router = express.Router()

router.post(
  '/',
  protect,
  authorizeRoles('BUSINESS_OWNER', 'LANDLORD'),
  validate(createPropertySchema),
  createProperty
)

router.get(
  '/',
  protect,
  authorizeRoles(
    'BUSINESS_OWNER',
    'LANDLORD',
    'PROPERTY_MANAGER',
    // Staff see only the properties assigned to them (needed to pick a property in forms).
    'STAFF'
  ),
  getProperties
)

// Declared before '/:propertyId' so "cards" is not read as an id.
router.get('/cards', protect, authorizeRoles('BUSINESS_OWNER', 'PROPERTY_MANAGER', 'STAFF'), handle(async (req) => ({ properties: await getPropertyCards(req.user) })))

router.get(
  '/:propertyId',
  protect,
  authorizeRoles(
    'BUSINESS_OWNER',
    'LANDLORD',
    'PROPERTY_MANAGER'
  ),
  getPropertyById
)

router.put(
  '/:propertyId',
  protect,
  authorizeRoles(
    'BUSINESS_OWNER',
    'LANDLORD'
  ),
  validate(updatePropertySchema),
  updateProperty
)

router.patch(
  '/:propertyId/deactivate',
  protect,
  authorizeRoles(
    'BUSINESS_OWNER',
    'LANDLORD'
  ),
  deactivateProperty
)

export default router