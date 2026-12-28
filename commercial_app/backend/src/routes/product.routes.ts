import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { allowRoles } from '../middlewares/role.middleware';

import {
  getProducts,
  getNextProductSku,
  getProductDetail,
  getProductBatches,
  getInventoryValuationSummary,
  getProductPriceReview,
  applyProductPriceReview,
  createProduct,
  updateProduct,
  convertProductToPackaged,
  updateProductStatus,
  deleteProduct,
} from '../controllers/product.controller';

import {
  createProductCostReference,
  getProductCostReferenceHistory,
  getProductCostReferenceOverview,
} from "../controllers/productCostReference.controller";

const router = Router();

router.get('/', authMiddleware, allowRoles('OWNER', 'STAFF'), getProducts);
router.get('/next-sku', authMiddleware, allowRoles('OWNER'), getNextProductSku);
router.get(
  "/valuation-summary",
  authMiddleware,
  allowRoles("OWNER"),
  getInventoryValuationSummary,
);
router.get(
  "/cost-references",
  authMiddleware,
  allowRoles("OWNER"),
  getProductCostReferenceOverview,
);
router.get(
  "/:id/cost-reference-history",
  authMiddleware,
  allowRoles("OWNER"),
  getProductCostReferenceHistory,
);
router.post(
  "/:id/cost-reference",
  authMiddleware,
  allowRoles("OWNER"),
  createProductCostReference,
);
router.get(
  "/price-review",
  authMiddleware,
  allowRoles("OWNER"),
  getProductPriceReview,
);
router.patch(
  "/:id/price-review",
  authMiddleware,
  allowRoles("OWNER"),
  applyProductPriceReview,
);
router.get(
  "/:id/batches",
  authMiddleware,
  allowRoles("OWNER"),
  getProductBatches,
);
router.get('/:id', authMiddleware, allowRoles('OWNER', 'STAFF'), getProductDetail);
router.post('/', authMiddleware, allowRoles('OWNER'), createProduct);
router.post(
  '/:id/convert-to-packaged',
  authMiddleware,
  allowRoles('OWNER'),
  convertProductToPackaged,
);
router.put('/:id', authMiddleware, allowRoles('OWNER'), updateProduct);
router.patch('/:id/status', authMiddleware, allowRoles('OWNER'), updateProductStatus);
router.delete('/:id', authMiddleware, allowRoles('OWNER'), deleteProduct);

export default router;
