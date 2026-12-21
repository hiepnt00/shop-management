import { Module } from "@nestjs/common";
import {
  AdvertisingController,
  ExpenseController,
} from "./expenses.controller";
import { DashboardController, ReportService } from "./dashboard";

@Module({
  controllers: [AdvertisingController, ExpenseController, DashboardController],
  providers: [ReportService],
})
export class ReportingModule {}
