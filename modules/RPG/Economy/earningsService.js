import { COMPANY_FINANCIAL_SEEDS } from './economyData.js';
import { calculateValuation, createEarningsReport, createInitialFundamentals } from './fundamentalsMath.js';

export class EarningsService {
  #db;

  constructor(db) {
    this.#db = db;
  }

  async init(companies) {
    const fundamentals = this.#db.collection('company_fundamentals');
    const reports = this.#db.collection('earnings_reports');
    await fundamentals.createIndex({ nextReportAt: 1 }, { name: 'fundamentals_due_reports' });
    await reports.createIndex({ ticker: 1, periodId: 1 }, { unique: true, name: 'earnings_ticker_period_unique' });
    await reports.createIndex({ status: 1, scheduledAt: 1 }, { name: 'earnings_report_schedule' });
    await reports.createIndex({ ticker: 1, reportedAt: -1 }, { name: 'earnings_ticker_recent' });

    const now = Date.now();
    for (const company of companies) {
      const seed = COMPANY_FINANCIAL_SEEDS[company.ticker];
      if (!seed) throw new Error(`Missing fictional financial seed for ${company.ticker}.`);
      await fundamentals.updateOne(
        { _id: company.ticker },
        { $setOnInsert: createInitialFundamentals(company, seed, now) },
        { upsert: true }
      );
    }
  }

  async prepareDueReport({ now, tickKey, intervalMs, stocks, activeEvents, recentEvents, createEvent }) {
    const due = await this.#db.collection('company_fundamentals')
      .find({ nextReportAt: { $lte: new Date(now) } })
      .sort({ nextReportAt: 1, _id: 1 })
      .limit(1)
      .toArray();
    const fundamentals = due[0];
    if (!fundamentals) return null;

    const { report, nextFundamentals } = createEarningsReport(fundamentals, now);
    const stock = stocks.find((entry) => entry.ticker === report.ticker);
    const event = stock ? createEvent({
      report,
      stock,
      activeEvents,
      recentEvents,
      stocks,
      tickKey,
      now,
      intervalMs,
    }) : null;
    nextFundamentals.lastReportId = report._id;
    if (!event && report.surprise.severity) report.eventSuppressed = 'active_or_recent_conflict';
    return { report, nextFundamentals, event };
  }

  async applyTickReport(reportPlan) {
    if (!reportPlan?.report || !reportPlan?.nextFundamentals) return;
    const { report, nextFundamentals } = reportPlan;
    await this.#db.collection('earnings_reports').updateOne(
      { _id: report._id },
      { $setOnInsert: report },
      { upsert: true }
    );
    const fundamentalsUpdate = { ...nextFundamentals };
    delete fundamentalsUpdate._id;
    await this.#db.collection('company_fundamentals').updateOne(
      { _id: report.ticker, lastReportId: { $ne: report._id } },
      { $set: fundamentalsUpdate }
    );
  }

  async getFundamentals(ticker) {
    return this.#db.collection('company_fundamentals').findOne({ _id: String(ticker).toUpperCase() });
  }

  async getRecentReports(ticker, limit = 4) {
    return this.#db.collection('earnings_reports')
      .find({ ticker: String(ticker).toUpperCase() })
      .sort({ reportedAt: -1 })
      .limit(Math.max(1, Math.min(12, Number(limit) || 4)))
      .toArray();
  }

  calculateValuation(fundamentals, price) {
    return calculateValuation(fundamentals, price);
  }
}
