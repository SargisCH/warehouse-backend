import { PAGE_SIZE, listPage } from 'src/repositories/list-page';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Query,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { User } from 'src/drizzle/schema';
import { ADMIN_ROLE } from '../auth/auth.constants';
import { AuthGuard } from 'src/modules/auth/auth.guard';
import { AuthUser } from 'src/modules/auth/auth.user.decorator';
import {
  BalancesQueryDto,
  ClientStatementQueryDto,
  ManagerStockQueryDto,
  SalesAnalysisQueryDto,
  SalesComparisonDto,
} from './report.dto';
import { ReportService } from './report.service';

// Finish aggregation and running balances before limiting the response.
async function reportPage<T extends { rows: unknown[] }>(
  result: Promise<T>,
  page?: number,
) {
  const report = await result;
  if (!listPage(page)) return report;
  return {
    ...report,
    totalCount: report.rows.length,
    rows: report.rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
  };
}

@ApiTags('Reports')
@ApiBearerAuth()
@UseGuards(AuthGuard)
// The global pipe only validates; these DTOs also need their values converted.
@UsePipes(new ValidationPipe({ transform: true }))
@Controller('report')
export class ReportController {
  constructor(private readonly reportService: ReportService) {}

  // «Վաճառքների վերլուծություն»
  @Get('sales-analysis')
  salesAnalysis(@AuthUser() user: User, @Query() query: SalesAnalysisQueryDto) {
    return reportPage(
      this.reportService.salesAnalysis(user, query),
      query.page,
    );
  }

  // «Վաճառքների համեմատական». A body, since periods and groupings nest.
  @Post('sales-comparison')
  salesComparison(@AuthUser() user: User, @Body() dto: SalesComparisonDto) {
    return reportPage(this.reportService.salesComparison(user, dto), dto.page);
  }

  // «Ըստ գնորդի քաղվածք»
  @Get('client-statement')
  clientStatement(
    @AuthUser() user: User,
    @Query() query: ClientStatementQueryDto,
  ) {
    return reportPage(
      this.reportService.clientStatement(user, query),
      query.page,
    );
  }

  // «Ըստ գնորդի մնացորդներ»
  @Get('client-balances')
  clientBalances(@AuthUser() user: User, @Query() query: BalancesQueryDto) {
    return reportPage(
      this.reportService.clientBalances(user, query),
      query.page,
    );
  }

  // «Ըստ մենեջերի մնացորդներ»
  @Get('manager-balances')
  managerBalances(
    @AuthUser() user: User & { role?: string },
    @Query() query: BalancesQueryDto,
  ) {
    if (user.role?.toLowerCase() !== ADMIN_ROLE) throw new ForbiddenException();
    return reportPage(
      this.reportService.managerBalances(user, query),
      query.page,
    );
  }

  // «Ըստ մենեջերի ապրանքի մնացորդ»
  @Get('manager-stock')
  managerStock(@AuthUser() user: User, @Query() query: ManagerStockQueryDto) {
    return reportPage(this.reportService.managerStock(user, query), query.page);
  }
}
