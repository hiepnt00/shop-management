import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { InventoryService } from "./inventory.service";
import { OrdersService } from "./orders.service";
import { PurchasingService } from "./purchasing.service";
import { InventoryReconciliationService } from "./store";

@Controller("orders")
class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() list(@Query() q: unknown) {
    return this.orders.list(q);
  }
  @Post() create(@Body() b: unknown) {
    return this.orders.create(b);
  }
  @Post("reorder-new") reorder(@Body() b: unknown) {
    return this.orders.reorder(b);
  }
  @Get("new-priority") newPriority() {
    return this.orders.newPriority();
  }
  @Get(":id") get(@Param("id") id: string) {
    return this.orders.get(id);
  }
  @Patch(":id") edit(@Param("id") id: string, @Body() b: unknown) {
    return this.orders.edit(id, b);
  }
  @Post(":id/transition") move(@Param("id") id: string, @Body() b: unknown) {
    return this.orders.move(id, b);
  }
  @Post(":id/cancel") cancel(@Param("id") id: string) {
    return this.orders.cancel(id);
  }
  @Post(":id/restore") restore(@Param("id") id: string) {
    return this.orders.restore(id);
  }
  @Get(":id/shipping") async shipping(@Param("id") id: string) {
    return (await this.orders.get(id)).shipping;
  }
  @Patch(":id/shipping") updateShipping(
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.orders.updateShipping(id, b);
  }
}
@Controller("cancelled-orders")
class CancelledController {
  constructor(private readonly orders: OrdersService) {}
  @Get() list(@Query() q: unknown) {
    return this.orders.list(q, true);
  }
}
@Controller("purchase-receipts")
class ReceiptController {
  constructor(private readonly receipts: PurchasingService) {}
  @Get() list(@Query() q: unknown) {
    return this.receipts.list(q);
  }
  @Post() create(@Body() b: unknown) {
    return this.receipts.create(b);
  }
  @Get(":id") get(@Param("id") id: string) {
    return this.receipts.get(id);
  }
  @Patch(":id") edit(@Param("id") id: string, @Body() b: unknown) {
    return this.receipts.edit(id, b);
  }
  @Post(":id/confirm") confirm(@Param("id") id: string, @Body() b: unknown) {
    return this.receipts.confirm(id, b);
  }
  @Post(":id/unconfirm") unconfirm(
    @Param("id") id: string,
    @Body() b: unknown,
  ) {
    return this.receipts.unconfirm(id, b);
  }
}
@Controller("inventory")
class InventoryController {
  constructor(private readonly inventory: InventoryService) {}
  @Get("summary") summary(@Query() q: unknown) {
    return this.inventory.summary(q);
  }
  @Get("skus/:skuId/lots") lots(
    @Param("skuId") id: string,
    @Query() q: unknown,
  ) {
    return this.inventory.lots(id, q);
  }
  @Get("skus/:skuId/allocations") allocations(
    @Param("skuId") id: string,
    @Query() q: unknown,
  ) {
    return this.inventory.allocations(id, q);
  }
  @Post("reconcile") reconcile() {
    return this.inventory.reconcile();
  }
}
@Module({
  controllers: [
    OrdersController,
    CancelledController,
    ReceiptController,
    InventoryController,
  ],
  providers: [
    InventoryReconciliationService,
    OrdersService,
    PurchasingService,
    InventoryService,
  ],
})
export class DomainModule {}
