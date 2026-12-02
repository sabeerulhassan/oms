import { Router } from "express";
import { createOrder, getOrders, updateOrderStatus, validateDiscount, bulkWaybillOrders, bulkMarkDispatched } from "../controllers/orders";

const router = Router();

router.post("/", createOrder);
router.get("/", getOrders);
router.post("/validate-discount", validateDiscount);
router.post("/bulk-waybill", bulkWaybillOrders);
router.post("/bulk-mark-dispatched", bulkMarkDispatched);
router.patch("/:id", updateOrderStatus);

export default router;