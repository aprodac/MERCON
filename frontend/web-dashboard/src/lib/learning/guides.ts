/** The written guide for each page: read in the Help panel, and walked through on the page itself. */

export interface GuidePart {
  /** How the button, box or heading starts on screen (its text, placeholder or aria-label). */
  find: string;
  text: string;
}

export interface GuideTask {
  title: string;
  steps: string[];
}

export interface PageGuide {
  about: string;
  /** In the order "Show me around" visits them. */
  parts?: GuidePart[];
  tasks?: GuideTask[];
  words?: [word: string, meaning: string][];
}

/** By page id from config/navigation.ts. Rename a button on a page → update its `find` here too. */
export const PAGE_GUIDES: Record<string, PageGuide> = {
  home: {
    about: 'Your day at a glance: where the trucks are and what needs doing now.',
    parts: [
      { find: 'Search the map', text: 'Type a truck, driver or trip to find it on the map.' },
      { find: 'Check timestamp', text: 'Driver photos and screenshots whose times still need checking. Click to open them.' },
      { find: 'Photos to send', text: 'New trip photos to pass on, for example to the customer on WhatsApp.' },
      { find: 'Delayed', text: 'Trips running late right now.' },
      { find: 'Expiring documents', text: 'Truck, driver and company papers that expired or will soon.' },
      { find: 'Monthly & Extra', text: "Today's monthly and extra trips, and how far each one is." },
      { find: 'More', text: 'Shortcuts: add a truck or a driver, a rate card or an invoice.' },
      { find: 'New Trip', text: 'Starts a new trip from here.' },
    ],
    tasks: [
      { title: 'Start your day', steps: ['Open each card that shows a number above 0.', 'Begin with Delayed, then Check timestamp.', 'Send the photos waiting in Photos to send.', 'Look at Expiring documents and remind or renew.'] },
    ],
    words: [['Extra', 'A single trip outside the monthly contract.'], ['Rate card', 'The agreed price for a route. The same thing as a quotation.']],
  },
  'live-map': {
    about: 'Every truck and trip on one map, updated as they move.',
    parts: [
      { find: 'Search trips, trucks and places', text: 'Find a trip, truck or driver, or a route such as “riyadh to jeddah”.' },
      { find: 'Show all units', text: 'Zooms out until every truck is in view.' },
      { find: 'Dark map', text: 'Switches between the light and the dark map.' },
      { find: 'How to read the map', text: 'Explains the colours and icons.' },
      { find: 'Exit', text: 'Goes back to the other pages.' },
    ],
    tasks: [
      { title: 'Find a truck', steps: ['Type its plate, its driver or its trip number in the search box.', 'Click the result. The map moves to it.', 'Open the trip to see its stops and times.'] },
      { title: 'See what needs fixing', steps: ['Open Live operations at the side.', 'Look at the list of things to fix: delays, late starts, missing drivers and lost GPS.', 'Click one to go to it.'] },
    ],
    words: [['GPS', 'The tracker that tells us where a truck is.']],
  },
  trips: {
    about: 'Every trip: who drives, which truck, where to, and how far it is.',
    parts: [
      { find: 'Search trip ID, driver, vehicle', text: 'Find a trip by its number, driver or truck.' },
      { find: 'Filters', text: 'Show only some trips, for example one customer or one driver.' },
      { find: 'Today', text: 'The days shown. Change it if you can’t find a trip.' },
      { find: 'Kanban View', text: 'Shows the trips as cards in columns, one column per status.' },
      { find: 'Export & Import', text: 'Download the list, or bring trips in from Excel.' },
      { find: 'New Trip', text: 'Creates a trip.' },
      { find: 'TRIP ID', text: 'One row per trip. Click a row to open it.' },
    ],
    tasks: [
      { title: 'Create a trip', steps: ['Click New Trip.', 'Choose the customer and the route. The price comes from the quotation.', 'Choose the driver, the truck and the start time.', 'Click Review & Confirm and check the details.', 'Click Confirm & Dispatch.'] },
      { title: 'Change the driver or truck', steps: ['Open the trip.', 'Open More actions.', 'Pick Reassign driver or Reassign truck.'] },
      { title: 'Cancel a trip', steps: ['Open the trip.', 'Click its status at the top and pick Cancel trip.', 'The driver and truck are free again. You can bring the trip back later.'] },
      { title: 'Send the customer a tracking link', steps: ['Open the trip.', 'Click Share.', 'Copy the customer tracking link and send it.'] },
    ],
    words: [['Dispatch', 'Sending the trip to the driver.'], ['Line type', 'One way, round trip, or by hours.'], ['3PL', 'Another company’s truck doing the trip for us.'], ['POD', 'Proof of delivery: the signed paper or photo.'], ['AWB', 'The customer’s own shipment number.']],
  },
  'check-timestamp': {
    about: 'Drivers send photos and screenshots at each stop. Here you check that the arrived and left times are right.',
    parts: [
      { find: 'Trip, customer, driver, truck', text: 'Find one trip in the list of trips waiting.' },
      { find: 'Refresh', text: 'Loads anything new that drivers have sent.' },
    ],
    tasks: [
      { title: 'Check a trip’s times', steps: ['Pick a trip on the left. The one waiting longest is a good start.', 'Look at the picture. Click it to zoom in.', 'Compare it with Arrived and Left, and correct them if they are wrong.', 'Save, and go on to the next picture.'] },
      { title: 'Let the AI read the screenshots', steps: ['Open the trip.', 'Click Fill with AI.', 'It saves only the times it is sure of. Check the rest yourself.'] },
    ],
    words: [['Timestamp', 'The date and time something happened.'], ['L / O', 'Loading or offloading: which kind of stop the picture is from.']],
  },
  'not-recorded': {
    about: 'Trips from past days that nobody started in the app. Tell the system what really happened.',
    parts: [
      { find: 'Select all trips', text: 'Ticks every trip in the list.' },
      { find: 'Mark completed', text: 'Marks the ticked trips as done.' },
    ],
    tasks: [
      { title: 'Record trips that happened', steps: ['Tick the trips that really took place.', 'Click Mark completed.', 'Check the number and confirm.'] },
      { title: 'A trip did not happen', steps: ['Click Open on that trip.', 'Cancel it, or give it to another driver.'] },
    ],
  },
  'job-orders': {
    about: 'What customers ordered: transport and other services, from the request until it is done.',
    parts: [
      { find: 'Search order no.', text: 'Find an order by its number, customer or site.' },
      { find: 'Needs attention', text: 'Orders that are waiting for you to do something.' },
      { find: 'New order', text: 'Creates an order.' },
    ],
    tasks: [{ title: 'Create an order', steps: ['Click New order.', 'Choose the customer.', 'Add each service they want.', 'Check the prices and save.'] }],
    words: [['Margin', 'The price minus what it costs us.']],
  },
  'service-catalogue': {
    about: 'The list of services you sell, such as transport, cranes or manpower, with their prices.',
    parts: [
      { find: 'Search services, types', text: 'Find a service or a type.' },
      { find: 'Add service', text: 'Adds something new that you sell.' },
    ],
    tasks: [
      { title: 'Add a service', steps: ['Click Add service and name it, for example Crane.', 'Click Add type for each kind, for example Crane 25 TON.', 'Click the type to set its price and the questions to ask.'] },
      { title: 'Stop selling a service', steps: ['Open the service.', 'Switch Offered off. Old orders keep it.'] },
    ],
  },
  'monthly-trips': {
    about: 'The trips of monthly contracts: one row per route, one box per day.',
    parts: [
      { find: 'Month grid', text: 'The whole month: routes down the side, days across.' },
      { find: 'Daily sets', text: 'All trucks of one customer for one day. A set runs from 06:00 to 06:00 the next morning.' },
      { find: 'Extra trips', text: 'Single trips outside the contracts.' },
      { find: 'Pick month', text: 'Jumps to another month.' },
      { find: 'Search route, driver', text: 'Find a route, driver, plate or trip.' },
      { find: 'New Trip', text: 'Adds one trip, or a whole month at once.' },
    ],
    tasks: [
      { title: 'Change the driver or truck for some days', steps: ['Click the first day, then hold Shift and click the last day.', 'Click Set driver or Set truck.', 'Pick the new one and confirm.'] },
      { title: 'Add a month of trips', steps: ['Click New Trip.', 'Pick Monthly / Bulk Add Trips.', 'Choose the customer, the route and the days.', 'Check them and confirm.'] },
      { title: 'Send today’s set on WhatsApp', steps: ['Open Daily sets.', 'Pick the customer.', 'Click Send set on WhatsApp.'] },
    ],
    words: [['Set', 'All the trucks a customer needs for one day.'], ['Not closed', 'A day that has passed, but its trip is not marked as completed.'], ['Double-booked', 'The same driver or truck is on two trips at once.']],
  },
  quotations: {
    about: 'The agreed price for each customer’s routes. New trips take their price from here.',
    parts: [
      { find: 'Search customers', text: 'Pick a customer to see their routes and prices.' },
      { find: 'New quotation', text: 'Adds prices for a customer.' },
      { find: 'Import Excel', text: 'Brings many prices in from an Excel file.' },
      { find: 'AI Studio', text: 'Upload a price agreement and let the AI read the prices for you.' },
      { find: 'Export Excel', text: 'Downloads the prices.' },
    ],
    tasks: [
      { title: 'Add a price for a route', steps: ['Click New quotation and choose the customer.', 'Click Add Route and choose from, to and any stops.', 'Choose the line type and the truck size.', 'Enter the price and the driver pay, then save.'] },
      { title: 'Change a price', steps: ['Pick the customer on the left.', 'Open the menu on the route’s row and click Edit.', 'Change the price and save.'] },
    ],
    words: [['Quotation', 'The agreed price for a route. Also called a rate card.'], ['Driver pay', 'What the driver gets for this trip.'], ['TT', 'Transit time: how long the route should take.'], ['Valid until', 'The last day this price can be used.']],
  },
  customers: {
    about: 'The companies you work for: contacts, trips, prices and what they owe.',
    parts: [
      { find: 'Outstanding', text: 'All the money customers still have to pay on their invoices.' },
      { find: 'Search customers', text: 'Find a customer by name or phone.' },
      { find: 'Owe money', text: 'Shows only customers with an unpaid invoice.' },
      { find: 'Export / import', text: 'Download the list, or add customers from Excel.' },
      { find: 'Add customer', text: 'Adds a new company.' },
    ],
    tasks: [
      { title: 'Add a customer', steps: ['Click Add customer.', 'Enter the company name, a contact person and their phone.', 'Choose the payment terms.', 'Save. Next, add their prices in Quotations.'] },
      { title: 'Send a statement of account', steps: ['Open the customer.', 'Open More actions.', 'Click Statement of account.'] },
    ],
    words: [['Outstanding', 'Invoiced but not paid yet.'], ['Overdue', 'Not paid, and the due date has passed.'], ['Net 30 Days', 'The customer has 30 days to pay.']],
  },
  'transit-times': {
    about: 'How long each route should take. A trip is late when it takes longer than this.',
    parts: [
      { find: 'No TT yet', text: 'Routes without a time. Their trips use the map’s time.' },
      { find: 'Running late', text: 'Routes where trips take more than 15 minutes too long.' },
      { find: 'Search place or #quotation', text: 'Find a route by its city or place.' },
    ],
    tasks: [
      { title: 'Set the time for a route', steps: ['Find the route.', 'Click Set TT, or the time shown, and enter the hours and minutes.', 'Or click Use as TT to take the time trips really took.'] },
    ],
    words: [['TT', 'Transit time: from leaving the loading place to reaching the offloading place.'], ['Given TT', 'The time agreed with the customer.']],
  },
  vehicles: {
    about: 'All your trucks: their driver, where they are, their papers and their status.',
    parts: [
      { find: 'Search Table', text: 'Find a truck by its plate.' },
      { find: 'All Statuses', text: 'Show only trucks that are free, on a trip or in maintenance.' },
      { find: 'Map', text: 'Shows the trucks on a map instead of a list.' },
      { find: 'Export / Import', text: 'Download the list, or add trucks from Excel.' },
      { find: 'Add Vehicle', text: 'Adds a truck.' },
    ],
    tasks: [
      { title: 'Add a truck', steps: ['Click Add Vehicle.', 'Enter the plate, the body type and the payload.', 'Add the tracker number if it has one.', 'Choose its driver, or leave that for later, and save.'] },
      { title: 'Send a truck to the workshop', steps: ['Open the menu at the end of the truck’s row.', 'Click Send to Workshop.', 'Fill in the service order and save. The truck shows as in maintenance.'] },
    ],
    words: [['Payload', 'The most weight the truck may carry.'], ['Odometer', 'The kilometres on the truck’s clock.'], ['ICCES ID', 'The number of the truck’s GPS tracker.'], ['Isthimara', 'The truck’s registration card.']],
  },
  drivers: {
    about: 'Your drivers: phone, truck, licence, trips and pay.',
    parts: [
      { find: 'Search Table', text: 'Find a driver by name or phone.' },
      { find: 'All Statuses', text: 'Show only drivers who are free, on a trip or off duty.' },
      { find: 'All Licenses', text: 'Show only drivers whose licence has expired, or is still valid.' },
      { find: 'Export / Import', text: 'Download the list, or add drivers from Excel.' },
      { find: 'Add Driver', text: 'Adds a driver.' },
    ],
    tasks: [
      { title: 'Add a driver', steps: ['Click Add Driver.', 'Enter the name and phone.', 'Enter the licence number and the day it expires.', 'Choose their usual truck if they have one, and save.'] },
      { title: 'Help a driver sign in to the app', steps: ['Open the driver and check that the phone and licence number are right.', 'The driver signs in to the driver app with their phone number and app password. An Admin sets the password in Users, under Drivers.', 'Look at Phone & App on the driver’s page to see if it works.'] },
    ],
    words: [['Iqama', 'The residence permit of a worker in Saudi Arabia.'], ['Bata', 'The daily allowance a driver gets on the road.']],
  },
  'driver-availability': {
    about: 'Who is free, on a trip or on leave, day by day.',
    parts: [
      { find: 'Find a driver', text: 'Shows one driver’s days.' },
      { find: 'Leave requests', text: 'Days off that drivers asked for and that nobody has answered yet.' },
      { find: 'Add leave', text: 'Gives a driver days off.' },
    ],
    tasks: [
      { title: 'Answer a leave request', steps: ['Open the request.', 'Check which trips are booked on those days.', 'Click Approve or Don’t approve.', 'Give the booked trips to another driver. Leave does not change them.'] },
      { title: 'Add leave yourself', steps: ['Click Add leave, or an empty day.', 'Pick the driver, the kind of leave and the first and last day.', 'Save.'] },
    ],
  },
  maintenance: {
    about: 'Truck services and repairs: what is due, what is in the workshop and what it cost.',
    parts: [
      { find: 'In workshop', text: 'Trucks being repaired now.' },
      { find: 'Due', text: 'Trucks that need a service, by kilometres or by date.' },
      { find: 'Scheduled', text: 'Services booked for later.' },
      { find: 'Service plans', text: 'Services that repeat, such as an oil change every 10,000 km.' },
      { find: 'Workshops', text: 'The workshops you use.' },
      { find: 'New service', text: 'Books a service or records a repair.' },
    ],
    tasks: [
      { title: 'Record a service', steps: ['Click New service and choose the truck.', 'Say what was done, and where and when.', 'Add the cost lines and whether it is paid.', 'Save.'] },
      { title: 'Get a warning before a service is due', steps: ['Open Service plans.', 'Name the service and choose the trucks.', 'Set how often, in km, in days or both.', 'Save. The truck shows under Due when it is time.'] },
    ],
  },
  'third-party': {
    about: 'Other transport companies whose trucks and drivers do trips for you.',
    parts: [
      { find: 'Search provider name', text: 'Find a company.' },
      { find: 'Export / Import', text: 'Download the list, or add companies from Excel.' },
      { find: 'Add Provider', text: 'Adds a company.' },
    ],
    tasks: [
      { title: 'Give a trip to another company', steps: ['Add the company here first.', 'Create the trip in Trips.', 'Choose the third-party provider instead of your own truck.', 'Enter what you pay them.'] },
    ],
    words: [['3PL', 'Third-party logistics: another company doing the trip for you.'], ['Provider', 'The other transport company.'], ['Outlay', 'What you paid them.']],
  },
  'finance-overview': {
    about: 'The company’s money on one page: what there is, what is owed, and what to do about it.',
    parts: [
      { find: 'Cash and bank', text: 'All the money in your bank and cash accounts today. Click any card to open its page.' },
      { find: 'Owed to us', text: 'Unpaid invoices. The redder the bar, the later they are.' },
      { find: 'Not billed yet', text: 'Finished trips with no invoice. Click to bill them.' },
      { find: 'What needs you', text: 'The most pressing things first. Click one to settle it.' },
      { find: 'Last 6 months', text: 'What you billed each month, and how much of it you kept.' },
      { find: 'Next 30 days', text: 'What is left in the bank if customers and you pay on time.' },
      { find: 'Who earns, who loses', text: 'The customers, trucks, routes and drivers that bring money or cost it.' },
    ],
    tasks: [
      { title: 'Check the company in a minute', steps: ['Look at the four cards for money today.', 'Look at Profit and its arrow: up or down on the period before.', 'Open the first lines under What needs you.'] },
      { title: 'See another period', steps: ['Click the dates on the Profit card.', 'Pick a month, quarter or year. The cards on top always show today.'] },
    ],
    words: [['Kept', 'What is left of the money billed after every cost: trips, trucks and salaries.'], ['Late', 'Past the day it should have been paid.']],
  },
  invoices: {
    about: 'Bills you send to customers, and what they have paid.',
    parts: [
      { find: 'Ready to bill', text: 'Finished trips that have no invoice yet.' },
      { find: 'Drafts', text: 'Invoices not approved yet. The customer does not owe them until you approve.' },
      { find: 'Unpaid', text: 'Sent, and waiting for the money.' },
      { find: 'Overdue', text: 'The due date has passed. Remind these customers.' },
      { find: 'Search invoices', text: 'Find an invoice by its number, customer, trip or AWB.' },
      { find: 'New invoice', text: 'Makes one invoice yourself.' },
      { find: 'Bill a month', text: 'The quick way: one draft per customer with all their trips of a month.' },
      { find: 'Record payment', text: 'Click it when the customer pays, all or a part.' },
      { find: 'Remind', text: 'Writes a reminder to a customer who is late.' },
      { find: 'Import from Excel', text: 'Makes the invoice from the sheet the customer sent back.' },
    ],
    tasks: [
      { title: 'Bill a month of trips', steps: ['Click Bill a month.', 'Pick the month, and Monthly, Extra or Both.', 'Choose the customers. Click Trips to leave out single trips.', 'Create the drafts, check each one and approve it.'] },
      { title: 'Record a payment', steps: ['Open the invoice and click Record payment. It shows that invoice only.', 'Enter less if the customer paid a part.', 'If they paid more invoices together, click Add another invoice.', 'Choose the date and the bank or cash account, and save.'] },
      { title: 'Fix an approved invoice', steps: ['An approved invoice can’t be edited.', 'To take back part or all of it, make a credit note from the invoice.'] },
    ],
    words: [['Draft', 'Not final yet. You can still change or delete it.'], ['Approve', 'Makes the invoice final and records it in the accounts.'], ['Balance', 'What is still to be paid.'], ['Void', 'Cancelled, but kept in the list.'], ['VAT', 'Value added tax, 15% in Saudi Arabia.']],
  },
  'credit-notes': {
    about: 'Money you give back to a customer or take off what they owe, for example after a wrong price.',
    parts: [
      { find: 'Credit notes', text: 'Every credit note you have made.' },
      { find: 'Refunds', text: 'Money you really paid back.' },
      { find: 'Credit left', text: 'Credit notes with an amount that is not used yet.' },
      { find: 'New credit note', text: 'Takes back part or all of an invoice.' },
    ],
    tasks: [
      { title: 'Credit part of an invoice', steps: ['Click New credit note and pick the invoice.', 'Choose the lines, or type the amount.', 'Write the reason. The customer sees it.', 'Check the amount and save.'] },
      { title: 'Pay the money back', steps: ['Open a credit note that has credit left.', 'Click Refund.', 'Choose the account you pay from and save.'] },
      { title: 'Use the credit on another invoice', steps: ['Open the credit note’s menu.', 'Click Use on invoices.', 'Choose how much goes to each invoice.'] },
    ],
    words: [['Credit note', 'The paper that says you take back part of an invoice.'], ['Refund', 'Paying the money back.']],
  },
  receivables: {
    about: 'Who owes you money, and for how long.',
    parts: [
      { find: 'By customer', text: 'One row per customer, with the total they owe.' },
      { find: 'By invoice', text: 'One row per unpaid invoice.' },
      { find: 'Collection forecast', text: 'When the money should come in.' },
      { find: '90+ days', text: 'The oldest debts. Start here.' },
      { find: 'Collect payment', text: 'Records money a customer has paid.' },
    ],
    tasks: [
      { title: 'Remind a customer', steps: ['Find the customer.', 'Open the menu on their row.', 'Click Remind.'] },
      { title: 'Record a payment for several invoices', steps: ['Click Collect payment.', 'Pick the customer and enter the amount.', 'Choose which invoices it pays and save.'] },
    ],
    words: [['Receivables', 'Money customers still have to pay you.'], ['Ageing', 'How many days a debt is old.'], ['DSO', 'How many days, on average, customers take to pay.']],
  },
  bills: {
    about: 'Bills you received from suppliers and transport companies, and what you have paid.',
    parts: [
      { find: 'New Bill', text: 'Enters a bill you received.' },
      { find: 'Search Table', text: 'Find a bill by its number or supplier.' },
      { find: 'Export', text: 'Downloads the list.' },
    ],
    tasks: [
      { title: 'Enter and pay a bill', steps: ['Click New Bill.', 'Choose the provider, or type who you pay.', 'Pick the expenses it covers, or add your own lines, and save.', 'Open the bill and click Approve Bill.', 'Click Record Payment when you pay it.'] },
    ],
    words: [['Bill', 'What you have to pay. An invoice is what others pay you.'], ['Approve', 'Records the bill in the accounts, so it can be paid.']],
  },
  expenses: {
    about: 'Daily costs such as fuel, tolls, salaries and repairs.',
    parts: [
      { find: 'To pay', text: 'Costs that are not paid yet.' },
      { find: 'Search expenses', text: 'Find a cost by who was paid, truck, driver or number.' },
      { find: 'Export', text: 'Downloads the list.' },
      { find: 'New expense', text: 'Records a cost.' },
    ],
    tasks: [
      { title: 'Record an expense', steps: ['Click New expense.', 'Pick what it was, for example fuel.', 'Enter the amount, the date and who was paid.', 'Say what it is for: a trip, a truck or the office.', 'Choose how it was paid and save.'] },
      { title: 'Give a driver a salary advance', steps: ['Click New expense and pick Salary Advance.', 'Choose the driver and enter the amount.', 'It is saved in Advances, because the driver owes it back.'] },
    ],
    words: [['Overhead', 'A cost that belongs to no single trip or truck, such as office rent.'], ['Not in ledger', 'The cost is saved, but not in the accounts yet. Open it to see why.']],
  },
  'driver-pay': {
    about: 'What you owe drivers for the trips they finished. Salaries are paid in HR & Payroll.',
    parts: [
      { find: 'Trip pay owed', text: 'All trip pay that is not paid yet.' },
      { find: 'To pay', text: 'The drivers waiting for money.' },
      { find: 'By month', text: 'What each month earned, paid and still owes. Admins also see the salary and the total.' },
      { find: 'Paid', text: 'Payments you already made.' },
    ],
    tasks: [
      { title: 'Pay a driver', steps: ['Find the driver under To pay and click Pay.', 'Tick the trips to pay.', 'Under Open advances, take off what the driver owes, if any.', 'Choose the date and the account, then pay.'] },
      { title: 'Undo a payment', steps: ['Open Paid.', 'Open the settlement.', 'Click Void settlement. The trips are owed again.'] },
    ],
    words: [['Settlement', 'One payment to a driver, covering several trips.'], ['Advance', 'Money the driver already got and owes back.']],
  },
  payroll: {
    about: 'Pay everyone their monthly salary. Each month goes from draft, to approved, to paid.',
    parts: [
      { find: 'Approve and pay', text: 'The line shows how far the month is.' },
      { find: 'All months', text: 'Every month, and how much of it is paid.' },
      { find: 'Salary cost in', text: 'What salaries cost this year. Click a month to open it.' },
    ],
    tasks: [
      { title: 'Do a month', steps: ['Click Start. Everyone with a salary is filled in, with their unpaid leave and loans.', 'Type overtime hours and bonuses. Days absent come from Attendance & leave, and fines from Fines & charges.', 'Click Approve. The cost goes into the ledger on the last day of the month.', 'Click Pay, choose the bank or cash account and the date. To pay only some people, tick them first.'] },
      { title: 'See a driver’s salary and trip pay together', steps: ['Open the month.', 'Click Salary + trip pay above the list. Each driver shows both, and the total.', 'Click the trip pay to see the trips.'] },
      { title: 'Pay GOSI', steps: ['Open the approved month.', 'Click Pay GOSI and choose the account.'] },
      { title: 'Fix a mistake after approving', steps: ['Click Undo beside each payment at the bottom.', 'Open the ⋯ menu and click Reopen for changes.', 'Correct it and approve again. What you typed is still there.'] },
    ],
    words: [['Net pay', 'What the person really gets.'], ['GOSI', 'Social insurance. The company pays a part; for Saudis a part also comes from the salary.'], ['Draft', 'Not in the ledger yet. You can still change everything.']],
  },
  employees: {
    about: 'Everyone the company pays: drivers, office and workshop. They do not need a login.',
    parts: [
      { find: 'Iqamas to renew', text: 'Click it to see only these people. Red is expired, amber ends in 60 days.' },
      { find: 'Ready to be paid', text: 'Click it to see who has no salary, IBAN or joining date.' },
      { find: 'Add drivers', text: 'Bring in drivers who are not on the list. Nothing is typed again.' },
      { find: 'Add employee', text: 'Add someone who is not a driver.' },
    ],
    tasks: [
      { title: 'Add someone', steps: ['Click Add employee.', 'Fill in the name, job, joining date, iqama and IBAN, then save.', 'Open the person again to upload the contract or iqama copy.'] },
      { title: 'Someone left', steps: ['Open End of service.', 'Click Leaving beside the person and choose their last day.', 'Their last month is paid up to that day.'] },
    ],
  },
  'salary-setup': {
    about: 'What each person earns every month: basic salary, housing, transport, food and more.',
    parts: [
      { find: 'Salaries every month', text: 'All monthly salaries added up. Each colour is one part of the pay.' },
      { find: 'Presets', text: 'Ready salaries, like Heavy driver, to fill the form quickly.' },
      { find: 'Set salary', text: 'Tick people first, then give them all the same salary.' },
    ],
    tasks: [
      { title: 'Give a raise', steps: ['Click the person.', 'Type the new amounts.', 'Choose the day it starts and save. Months before that day keep the old salary.'] },
      { title: 'Set many people at once', steps: ['Tick the people.', 'Click Set salary.', 'Pick a preset or type the amounts, choose the start day and save.'] },
      { title: 'Fix a wrong amount', steps: ['Click the person.', 'Under History, click the pencil beside the wrong salary.', 'Correct it and save.'] },
    ],
  },
  leave: {
    about: 'Who was at work and who was away, day by day, and how much annual leave everyone has left.',
    parts: [
      { find: 'Month', text: 'A square for each day. Green is at work, red is a day without pay, blue is paid leave, grey is the day off.' },
      { find: 'Day', text: 'One day at a time, with a line for each person. Easiest on a phone.' },
      { find: 'Days without pay', text: 'These days come off this month’s payroll by themselves.' },
      { find: 'Leave left', text: 'Annual leave earned and not taken yet. Click a person to change their day off.' },
    ],
    tasks: [
      { title: 'Mark someone absent', steps: ['Click the day beside their name.', 'Choose Absent, no pay. The square turns red and the day comes off their pay.', 'Made a mistake? Click Undo, or click the day again and choose At work.'] },
      { title: 'Mark several days', steps: ['Click the first day.', 'Set Until to the last day.', 'Choose what it was. Days off in between count too.'] },
      { title: 'Mark everyone', steps: ['Click the date at the top of the sheet.', 'Choose what the day was. People with the day off are left out.'] },
      { title: 'Someone worked on their day off', steps: ['Click the day beside their name.', 'Choose Worked on their day off. The square turns dark green.', 'To pay for it, type the hours under Overtime hours in Payroll.'] },
      { title: 'Someone came back early', steps: ['Click the day they came back.', 'Set Until to the last day of the leave.', 'Choose At work.'] },
      { title: 'Enter leave from before', steps: ['Open Leave left and click the person.', 'Type how many days they had left, and on which day.'] },
      { title: 'Save the sheet', steps: ['Click the three dots beside Add leave.', 'Choose Excel or PDF.'] },
    ],
    words: [['Annual leave', 'Paid holiday. By law 21 days a year, and 30 after 5 years.']],
  },
  'staff-loans': {
    about: 'Loans, fines and other money that comes back from salaries.',
    parts: [
      { find: 'Staff still owe', text: 'All open loans added up.' },
      { find: 'Without a plan', text: 'Loans that nothing is taken back for by itself.' },
      { find: 'Give a loan', text: 'Any size, from next month’s salary early to a loan over a year.' },
      { find: 'Fines & charges', text: 'Traffic fines, damage and other costs someone has to pay back.' },
    ],
    tasks: [
      { title: 'Give a loan', steps: ['Click Give a loan and choose the person.', 'Type the amount and how much to take back each month.', 'Choose the bank or cash account and save.', 'Each payroll takes the amount back by itself.'] },
      { title: 'Take a fine from a salary', steps: ['Open the expense the company paid and click Take this from a salary. For one without an expense, click Fines & charges, then Add a fine or charge.', 'Check the person, and write what it is for. It is printed on the payslip.', 'Take all of it at once, or type an amount for each month.', 'The payroll fills it in by itself.'] },
      { title: 'Skip or change a month', steps: ['Open the month in Payroll.', 'Change the amount under Advance back.'] },
    ],
  },
  'end-of-service': {
    about: 'What people get when they leave, and settling them on their last day.',
    parts: [
      { find: 'If everyone left today', text: 'End of service and unused leave of everyone, by law.' },
      { find: 'Book the month', text: 'Puts what they earned this month into the books. Do it once a month.' },
      { find: 'What each person has earned', text: 'The line on the bar is 5 years. After it, each year earns double.' },
    ],
    tasks: [
      { title: 'Settle someone who leaves', steps: ['Click Leaving beside the person.', 'Choose why they leave and their last day. The amounts fill in.', 'Check the leave days and loans, then approve.', 'Click Pay when the money is sent.'] },
      { title: 'Undo a settlement', steps: ['Click the undo arrow once to undo the payment.', 'Click it again to undo the settlement.'] },
    ],
    words: [['End of service', 'Money the law gives a person for the years they worked.'], ['Set aside', 'A cost already in the books, not paid yet.']],
  },
  'payroll-reports': {
    about: 'What salaries cost, who got what, GOSI, and the list for the bank.',
    parts: [
      { find: 'Register', text: 'Every person and month, line by line.' },
      { find: 'Bank list', text: 'Names, IBANs and amounts to send from the bank.' },
      { find: 'You still owe', text: 'Salaries, GOSI and settlements not paid yet.' },
    ],
    tasks: [
      { title: 'Get the list for the bank', steps: ['Click Bank list and choose the month.', 'Check nobody is missing an IBAN.', 'Click Excel. Copy it into your bank’s own form.'] },
      { title: 'Send a report to the accountant', steps: ['Choose the months.', 'Click Register or GOSI.', 'Click Excel or PDF.'] },
    ],
  },
  payslips: {
    about: 'A payslip for each person and month, in English and Arabic.',
    parts: [
      { find: 'Open payslip', text: 'Opens the PDF. Print it or send it.' },
      { find: 'Print all', text: 'One PDF with a page for each person.' },
    ],
    tasks: [
      { title: 'Print a month', steps: ['Click the month at the top.', 'Click Print all. One page a person opens.', 'Print it and let everyone sign theirs.'] },
      { title: 'Find one person’s payslips', steps: ['Type the name. Payslips of all months show.'] },
    ],
  },
  'payroll-settings': {
    about: 'Where payroll goes in your books, the GOSI rates, and how a day and overtime are worked out.',
    parts: [
      { find: 'What payroll does in your books', text: 'What is booked at each step.' },
      { find: 'Ledger accounts', text: 'The accounts payroll uses in the ledger.' },
      { find: 'Rates and rules', text: 'GOSI rates, working hours, overtime and pay day.' },
    ],
    tasks: [
      { title: 'Set it up the first time', steps: ['Click Set up the accounts for me.', 'Check the GOSI rates with your accountant.', 'Set the pay day and save.'] },
    ],
    words: [['Payable', 'Money the company owes but has not paid yet.']],
  },
  'supplier-credits': {
    about: 'Money suppliers owe back to you, for example for something you returned.',
    parts: [
      { find: 'Supplier credits', text: 'Every credit a supplier gave you.' },
      { find: 'Money received back', text: 'Money they really paid back.' },
      { find: 'Credit left', text: 'Credits you can still use.' },
    ],
    tasks: [
      { title: 'Record a supplier credit', steps: ['Go to Bills and open the bill.', 'Open its ⋯ menu and click Supplier credit / return.', 'Enter what they credit and save. It shows here.'] },
      { title: 'Record money they paid back', steps: ['Open the ⋯ menu on the credit.', 'Click Money back.', 'Choose the account it came into and save.'] },
    ],
    words: [['Supplier credit', 'Also called a debit note: you owe the supplier less.']],
  },
  payables: {
    about: 'Who you owe money to, and when it is due.',
    parts: [
      { find: 'By vendor', text: 'One row per supplier, with the total you owe.' },
      { find: 'By bill', text: 'One row per unpaid bill.' },
      { find: 'Payment schedule', text: 'What is due each week, and whether the bank has enough.' },
      { find: 'Pay bills', text: 'Pays one or more bills.' },
    ],
    tasks: [
      { title: 'Pay several bills at once', steps: ['Open By bill and tick the bills.', 'Click Pay selected.', 'Choose the bank or cash account and confirm.'] },
    ],
    words: [['Payables', 'Money you still have to pay.'], ['Vendor', 'A supplier: someone you buy from.']],
  },
  'bank-accounts': {
    about: 'Your bank accounts and cash drawers, with the money in each.',
    parts: [
      { find: 'All accounts', text: 'Shows bank and cash together.' },
      { find: 'Transfer', text: 'Moves money between your own accounts.' },
      { find: 'New account', text: 'Adds a bank account or a cash drawer.' },
    ],
    tasks: [
      { title: 'Add an account', steps: ['Click New account.', 'Choose bank or cash.', 'Enter the name, and the IBAN for a bank.', 'Enter the opening balance and save.'] },
      { title: 'Move money between accounts', steps: ['Click Transfer.', 'Choose from and to, and the amount.', 'Add bank charges if there were any, and save.'] },
    ],
    words: [['Book balance', 'What the system says is in the account. The bank may show a different amount until you reconcile.'], ['Opening balance', 'What was in the account when you started using this system.']],
  },
  'contra-entries': {
    about: 'Money moved between your own accounts: cash to bank, bank to cash, or bank to bank.',
    parts: [
      { find: 'Cash deposit', text: 'Cash you took to the bank.' },
      { find: 'Cash withdrawal', text: 'Cash you took out of the bank.' },
      { find: 'Bank to bank', text: 'Money sent from one bank account to another.' },
      { find: 'New contra', text: 'Records a move.' },
    ],
    tasks: [
      { title: 'Record a move', steps: ['Click New contra.', 'Choose from and to.', 'Enter the amount, the date and any bank charges.', 'Save.'] },
    ],
    words: [['Contra', 'Moving your own money from one pocket to another. You earn and spend nothing.']],
  },
  reconciliation: {
    about: 'Checks that the system and your bank statement show the same money.',
    parts: [{ find: 'New account', text: 'Add a bank account first, then you can check it here.' }],
    tasks: [
      { title: 'Check a bank statement', steps: ['Choose the account.', 'Type the statement’s date and closing balance.', 'Tick every line that is on the statement.', 'When the matched balance equals the closing balance, finish it.'] },
      { title: 'The two don’t match', steps: ['Look for a line on the statement that is not in the system, such as a bank fee.', 'Record it, for example as an expense.', 'Come back and tick it.'] },
    ],
    words: [['Reconcile', 'Compare two lists until they agree.'], ['Closing balance', 'The last amount on the bank statement.']],
  },
  advances: {
    about: 'Money paid before the work or the bill: from customers, or to suppliers and drivers.',
    parts: [
      { find: 'Customer Advances', text: 'Money customers paid you early.' },
      { find: 'Supplier Advances', text: 'Money you paid a supplier early.' },
      { find: 'Employee Advances', text: 'Money a driver got early and owes back.' },
      { find: 'New advance', text: 'Records an advance.' },
    ],
    tasks: [
      { title: 'Give a driver an advance', steps: ['Click New advance and pick Employee advance.', 'Choose the driver, the amount and the account.', 'Save. Take it back later in Driver pay.'] },
      { title: 'Use a customer’s advance on an invoice', steps: ['Open the menu on the advance.', 'Click Apply credits.', 'Choose the invoices, or click Auto-allocate, and save.'] },
    ],
    words: [['Apply', 'Use the advance to pay an invoice or bill.'], ['Remaining', 'The part that is not used yet.']],
  },
  'journal-entries': {
    about: 'Every record in the accounts. Invoices, bills and payments make theirs by themselves, so you rarely add one.',
    parts: [
      { find: 'Search reference', text: 'Find an entry by its number or note.' },
      { find: 'Source: All Sources', text: 'Show only entries from invoices, bills, payments and so on.' },
      { find: 'New entry', text: 'Adds an entry by hand. For accountants.' },
    ],
    tasks: [
      { title: 'Add an entry by hand', steps: ['Click New entry.', 'Choose the date and an open period.', 'Add at least two lines. Debit and credit must be equal.', 'Save it as a draft, or save and post it.'] },
      { title: 'Fix a wrong entry', steps: ['A posted entry can’t be edited.', 'Click Void. The system adds the opposite entry.', 'Add the right one.'] },
    ],
    words: [['Debit and credit', 'The two sides of every record. They are always equal.'], ['Post', 'Make it final in the accounts.']],
  },
  'general-ledger': {
    about: 'Every movement in each account, one line at a time.',
    parts: [
      { find: 'Ledger summary', text: 'All accounts, with their opening and closing amounts.' },
      { find: 'Account ledger', text: 'Every line of one account.' },
      { find: 'Monthly summary', text: 'One account, month by month.' },
      { find: 'Customize', text: 'Choose what the page shows.' },
      { find: 'Export', text: 'Downloads it.' },
    ],
    tasks: [
      { title: 'See why an amount changed', steps: ['Open Account ledger.', 'Select the account and the dates.', 'Look through the lines. Each one shows the voucher it came from.'] },
    ],
    words: [['Ledger', 'The book with every movement of money.'], ['Voucher', 'The record behind a line, such as an invoice or a payment.']],
  },
  'chart-of-accounts': {
    about: 'The list of accounts that all money is sorted into, such as fuel, rent or sales.',
    parts: [
      { find: 'Assets', text: 'What the company owns, such as money in the bank and unpaid invoices.' },
      { find: 'Liabilities', text: 'What the company owes.' },
      { find: 'Expenses', text: 'What the company spends.' },
      { find: 'Search Table', text: 'Find an account by its name or code.' },
      { find: 'Add Account', text: 'Adds an account. Ask your accountant first.' },
    ],
    tasks: [
      { title: 'Add an account', steps: ['Click Add Account.', 'Enter a code that is not used yet, and a name.', 'Choose the type, and a parent if it belongs under another account.', 'Save.'] },
    ],
    words: [['Equity', 'What belongs to the owners.'], ['Direct posting', 'Money can be booked on this account. A header only groups other accounts.']],
  },
  'period-close': {
    about: 'Closes a month when its accounts are finished, so nobody changes it by mistake.',
    parts: [
      { find: 'Generate periods', text: 'Makes all periods of a year at once.' },
      { find: 'New period', text: 'Makes one period.' },
      { find: 'Close fiscal year', text: 'The last step of the year. For the accountant.' },
    ],
    tasks: [
      { title: 'Close a month', steps: ['Pick the month.', 'Work through the checks: drafts, bank accounts and the trial balance.', 'Close it. Only an Admin can.'] },
      { title: 'Change something in a closed month', steps: ['An Admin reopens the month and writes why.', 'Make the change.', 'Close the month again.'] },
    ],
    words: [['Period', 'Usually one month. Records only go into an open period.'], ['Close', 'No more changes, but an Admin can reopen it.'], ['Lock', 'Closed for ever. It can’t be undone.']],
  },
  'profit-and-loss': {
    about: 'Did the company make money? Income minus costs, for the dates you pick.',
    parts: [
      { find: 'Revenue', text: 'What you earned from your work.' },
      { find: 'Direct costs', text: 'What the trips cost: fuel, driver pay, other transport companies.' },
      { find: 'Overheads', text: 'Costs of running the company, such as rent and office salaries.' },
      { find: 'Net profit', text: 'What is left after all costs.' },
      { find: 'Month by month', text: 'Shows each month in its own column.' },
      { find: 'Previous period', text: 'Compares with the time just before.' },
      { find: 'Print', text: 'Prints it or saves it as PDF.' },
      { find: 'Export', text: 'Downloads it.' },
    ],
    tasks: [{ title: 'Compare with last year', steps: ['Pick the dates.', 'Click Same period last year.', 'Look for the lines that changed most.'] }],
    words: [['Revenue', 'What you earned from your work.'], ['Net profit', 'What is left after all costs.']],
  },
  'balance-sheet': {
    about: 'What the company owns and owes on one day.',
    parts: [
      { find: 'As of', text: 'The day you are looking at.' },
      { find: 'Assets', text: 'What the company owns: money in the bank, and what customers owe.' },
      { find: 'Liabilities', text: 'What the company owes.' },
      { find: 'Equity', text: 'What belongs to the owners: their money and the profit.' },
      { find: 'Last month end', text: 'Compares with the end of last month.' },
      { find: 'Current ratio', text: 'Above 1 means you can pay what is due soon.' },
      { find: 'Export', text: 'Downloads it.' },
    ],
    words: [['Assets', 'What you own.'], ['Liabilities', 'What you owe.'], ['Equity', 'Assets minus liabilities: the owners’ part.']],
  },
  'trial-balance': {
    about: 'A check that the accounts add up: total debit must equal total credit.',
    parts: [
      { find: 'Accounting period', text: 'The month or dates you are checking.' },
      { find: 'Debits', text: 'Debits and credits must be the same. If not, ask your accountant.' },
      { find: 'Export', text: 'Downloads it, for example for your accountant.' },
    ],
    tasks: [{ title: 'Check a month', steps: ['Pick the period.', 'See that total debit and total credit are equal.', 'Look for accounts with an amount you don’t expect, and open their ledger.'] }],
    words: [['Trial balance', 'The list of all accounts with their amounts.']],
  },
  'trip-profitability': {
    about: 'What each trip earned after driver pay and its other costs.',
    parts: [
      { find: 'Margin', text: 'What is left of each trip after its costs.' },
      { find: 'Losing trips', text: 'Trips that cost more than they earned.' },
      { find: 'No price', text: 'Trips without a billing amount. Add it so they count properly.' },
      { find: 'Customers', text: 'Adds the trips up per customer.' },
      { find: 'Lanes', text: 'Adds the trips up per route.' },
    ],
    tasks: [{ title: 'Find out why a trip lost money', steps: ['Click Losing trips.', 'Open the trip’s row to see what it cost.', 'Check the price in Quotations if the route always loses.'] }],
    words: [['Lane', 'A route, for example Riyadh to Jeddah.'], ['Margin', 'What is left of the price after the costs.']],
  },
  'vat-return': {
    about: 'The numbers you need for your VAT return to ZATCA.',
    parts: [
      { find: 'Last quarter', text: 'The dates of the return. Pick the right quarter or month first.' },
      { find: 'Output VAT on sales', text: 'VAT you charged your customers.' },
      { find: 'Input VAT on purchases', text: 'VAT you paid to suppliers. You get it back.' },
      { find: 'Net VAT payable', text: 'What you pay to ZATCA: the first minus the second.' },
      { find: 'Documents CSV', text: 'Downloads every invoice and bill behind the numbers.' },
    ],
    tasks: [{ title: 'Prepare the return', steps: ['Approve all invoices and bills of the period first. Drafts don’t count.', 'Pick the period.', 'Copy each box into the ZATCA form.'] }],
    words: [['Output VAT', 'VAT you charged customers.'], ['Input VAT', 'VAT you paid suppliers and can take off.'], ['Net VAT due', 'Output minus input: what you pay to ZATCA.']],
  },
  'cash-flow': {
    about: 'Where cash came from and where it went.',
    parts: [
      { find: 'CASH FLOW FROM OPERATING', text: 'Cash from daily work: customers paying, costs paid.' },
      { find: 'CASH FLOW FROM INVESTING', text: 'Cash for big things, such as buying a truck.' },
      { find: 'CASH FLOW FROM FINANCING', text: 'Loans, and money from or to the owners.' },
    ],
    words: [['Net change in cash', 'How much more or less cash you have than at the start.']],
  },
  'vehicle-pnl': {
    about: 'What each truck earned and cost, so you can see which ones make money.',
    parts: [
      { find: 'Compare', text: 'Compares with another period.' },
      { find: 'Search trucks', text: 'Find a truck or driver.' },
      { find: 'Cost setup', text: 'Enter costs that are on no trip, such as insurance and salaries.' },
      { find: 'Export', text: 'Downloads it.' },
    ],
    tasks: [{ title: 'Find trucks that lose money', steps: ['Pick the period.', 'Click Loss.', 'Click a truck to see where its money went.', 'If a truck says Missing data, fill in Cost setup first.'] }],
    words: [['P&L', 'Profit and loss: income minus costs.'], ['Contribution', 'Trip income minus the truck’s direct costs, before salary and ownership costs.'], ['Depreciation', 'The value a truck loses each month.']],
  },
  'vehicle-cost-setup': {
    about: 'Costs that are on no trip: what each truck costs to own, and each driver’s salary. Vehicle P&L uses them.',
    parts: [
      { find: 'Trucks with ownership costs', text: 'How many trucks are filled in.' },
      { find: 'Drivers (', text: 'Switches to the driver salaries.' },
      { find: 'Search', text: 'Find a truck.' },
    ],
    tasks: [{ title: 'Fill in a truck', steps: ['Find it and click Set up.', 'Enter the purchase price, the date and how many years you will use it.', 'Add yearly costs such as insurance, and save.'] }],
    words: [['Life', 'How many years you expect to use the truck.'], ['Resale', 'What you expect to sell it for at the end.']],
  },
  reports: {
    about: 'Ready-made reports: delays, trip sheets for customers and profit.',
    parts: [
      { find: 'Daily delay report', text: 'Which trucks were late, by how much, and for whom.' },
      { find: 'Stop delays and reasons', text: 'Every late stop, and why it was late.' },
      { find: 'Overall trip sheet', text: 'All customers’ trips on one sheet, for a day or a month.' },
      { find: 'Monthly trip sheet', text: 'The month’s sheet you send to a customer.' },
      { find: 'Statement of account', text: 'What one customer was billed, paid and still owes.' },
      { find: 'Quick report', text: 'Make your own list: pick what to show, then download it.' },
    ],
    tasks: [
      { title: 'Send a customer their monthly sheet', steps: ['Open Monthly trip sheet.', 'Pick the customer and the month.', 'Check the trips and download the Excel.'] },
    ],
  },
  'report-builder': {
    about: 'Make your own reports, save them, and have them sent on a schedule.',
    parts: [
      { find: 'Start Quick Wizard', text: 'The easy way: answer a few questions and get a report.' },
      { find: 'Open Advanced Builder', text: 'More choices: drag the fields you want into the report.' },
      { find: 'e.g. driver revenue and trips', text: 'Or type what you want to know in your own words.' },
      { find: 'Report Library', text: 'Reports that were saved.' },
      { find: 'Scheduled Deliveries', text: 'Reports that are sent by themselves.' },
    ],
    tasks: [{ title: 'Make a simple report', steps: ['Click Start Quick Wizard.', 'Pick what it is about, the question and the dates.', 'Look at the result and download or save it.'] }],
  },
  documents: {
    about: 'Papers of trucks, drivers and the company, with a warning before they expire.',
    parts: [
      { find: 'Expired', text: 'Papers that are no longer valid. Renew these first.' },
      { find: 'Expiring in 30 days', text: 'Papers to renew soon.' },
      { find: 'Missing', text: 'Papers a truck or driver must have but that nobody uploaded.' },
      { find: 'Plate, driver, document number', text: 'Find a paper by its plate, driver or number.' },
      { find: 'Upload', text: 'Adds a paper.' },
    ],
    tasks: [
      { title: 'Add or renew a document', steps: ['Click Upload.', 'Choose the truck or driver and the kind of document.', 'Pick the file and enter the expiry date.', 'Save.'] },
      { title: 'Get back a deleted document', steps: ['Open Recently deleted.', 'Click Restore. Documents stay there for 30 days.'] },
    ],
    words: [['Compliant', 'Has every paper it needs, and none has expired.'], ['Not verified', 'Uploaded, but nobody has checked it yet.']],
  },
  users: {
    about: 'Who can sign in to the system, and as what.',
    parts: [
      { find: 'Team', text: 'Admins and operators.' },
      { find: 'Search name', text: 'Find someone by name, username or phone.' },
      { find: 'Add user', text: 'Adds an admin or an operator.' },
    ],
    tasks: [
      { title: 'Add a colleague', steps: ['Click Add user.', 'Enter their name, username and a password.', 'Choose Admin or Operator and save.', 'Give them the username and password. They can change the password in Settings.'] },
      { title: 'Someone leaves the company', steps: ['Open the menu on their row.', 'Click Deactivate. They can’t sign in any more, and their work stays.'] },
    ],
    words: [['Admin', 'Can do everything, also users and settings.'], ['Operator', 'Does the daily work: trips, drivers and documents.'], ['Driver', 'Uses only the driver app. Add drivers in Drivers.']],
  },
  feedback: {
    about: 'Problems and ideas your team sent, and what happened with them.',
    parts: [
      { find: 'Open', text: 'Not handled yet.' },
      { find: 'Fixed', text: 'Done.' },
      { find: 'Send feedback', text: 'Report a problem or an idea. Alt+F does the same on any page.' },
    ],
    tasks: [{ title: 'Report a problem', steps: ['Go to the page where it happens.', 'Press Alt+F.', 'Write what you did and what went wrong, then send it.'] }],
  },
  notifications: {
    about: 'Alerts and reminders from the system.',
    parts: [
      { find: 'Unread', text: 'The ones you have not read.' },
      { find: 'Emergency & Expired', text: 'Urgent ones. Look here first.' },
      { find: 'Mark All as Read', text: 'Clears the unread mark from all of them.' },
    ],
  },
  'system-settings': {
    about: 'Your own profile and password, and the company details that are printed on invoices.',
    parts: [
      { find: 'Your profile', text: 'Your name, email and phone.' },
      { find: 'Change password', text: 'Sets a new password for you.' },
      { find: 'Company', text: 'Legal name, VAT number and CR number, as on your papers.' },
      { find: 'Region & time', text: 'The time zone for all dates in the system.' },
    ],
    tasks: [{ title: 'Change your password', steps: ['Enter your current password.', 'Enter the new one twice.', 'Click Change password.'] }],
    words: [['CR number', 'Your commercial registration, 10 digits.']],
  },
  branding: { about: 'The name, logo and colours people see in the dashboard. The phone apps’ icons are not changed here.', tasks: [{ title: 'Change the logo', steps: ['Click Upload and pick the picture.', 'Look at the preview.', 'Click Save.'] }] },
  assistant: {
    about: 'Settings for the small assistant that asks about extra charges after a trip.',
    parts: [
      { find: 'What it reports', text: 'What it asks about, and how far back.' },
      { find: 'Look', text: 'Its cap, flag and headset.' },
      { find: 'Preview', text: 'See how it looks before you save.' },
    ],
    tasks: [{ title: 'Switch the assistant off', steps: ['Turn off every report under What it reports.', 'Click Save. It disappears for everyone.'] }],
    words: [['Extra charges', 'Costs added to a trip, such as waiting time or labour.']],
  },
  zatca: {
    about: 'Connects your company to ZATCA, so your invoices are sent to the tax authority automatically.',
    parts: [
      { find: 'Business details', text: 'Step 1: your company, exactly as on the VAT registration.' },
      { find: 'Connect to ZATCA', text: 'Step 2: enter the code (OTP) from the Fatoora website.' },
      { find: 'Compliance checks', text: 'Step 3: ZATCA tests a few sample invoices.' },
      { find: 'Go live', text: 'Step 4: real invoices are sent from here on.' },
      { find: 'Simulation', text: 'Practise here first. Nothing is final yet.' },
    ],
    words: [['ZATCA', 'The Saudi tax authority.'], ['Fatoora', 'ZATCA’s website and system for e-invoices.'], ['OTP', 'A code that works once.']],
  },
  'support-access': { about: 'Shows when Linaul support opened your system, who it was, and lets you end their visit.', parts: [{ find: 'Sessions', text: 'Every support visit, newest first.' }], tasks: [{ title: 'End a support visit', steps: ['Find the session that says Signed in now.', 'Click End now. They are signed out at once.'] }] },
  'module-governance': { about: 'Switches parts of the software on or off for the whole company.', tasks: [{ title: 'Switch a module off', steps: ['Find the module and switch it off.', 'Choose whether people see it as coming soon or not at all.', 'Click Save changes.'] }], words: [['Module', 'One part of the software, such as Finance or Maintenance.']] },
  locations: {
    about: 'Every pickup and delivery place, per customer, with its pin on the map.',
    parts: [
      { find: 'Pin needed', text: 'Places without a map pin. Drivers can’t navigate to them properly.' },
      { find: 'All Customers', text: 'Show the places of one customer.' },
      { find: 'Export / Import', text: 'Download the list, or add places from Excel.' },
      { find: 'Add Location', text: 'Adds a place.' },
    ],
    tasks: [{ title: 'Add a place', steps: ['Click Add Location and choose the customer.', 'Enter the name and a short code.', 'Paste a Google Maps link, or search the address.', 'Check that the pin is at the right gate, then save.'] }],
    words: [['Pin', 'The exact point on the map.']],
  },
  taxonomy: {
    about: 'The choices in the lists you pick from: truck sizes, line types and billing types.',
    parts: [
      { find: 'Vehicle Classes', text: 'Truck sizes, such as 10 TON.' },
      { find: 'Line Types', text: 'Kinds of trip, such as a round trip.' },
      { find: 'Billing Types', text: 'Monthly or extra.' },
      { find: 'Add option', text: 'Adds a new choice to a list.' },
    ],
    words: [['Taxonomy', 'The fixed lists of choices used everywhere.'], ['Canonical', 'Built in. It can’t be deleted.']],
  },
  'taxonomy-settings': { about: 'Starting lists of truck sizes, line types and billing types for a new company. The app does not use them yet; change the real lists in Taxonomy.' },
  'document-types': {
    about: 'Which papers every truck, driver or trip needs.',
    parts: [{ find: 'Add document type', text: 'Adds a kind of paper.' }, { find: 'REQUIREMENT', text: 'Required papers show as missing in Documents until someone uploads them.' }],
    tasks: [{ title: 'Ask for a new paper', steps: ['Click Add document type.', 'Enter its name and say if it is for drivers, trucks or trips.', 'Tick Requires expiry date if it can expire.', 'Save.'] }],
  },
  'recycle-bin': {
    about: 'Things that were deleted. Put them back, or remove them for good.',
    parts: [{ find: 'Everything', text: 'All deleted things. The boxes beside it show one kind only.' }, { find: 'Search Table', text: 'Find something that was deleted.' }],
    tasks: [{ title: 'Get something back', steps: ['Find it in the list.', 'Click Restore. It returns to its own page.'] }],
    words: [['Delete permanently', 'Gone for good. It can’t be undone.']],
  },
  'audit-log': { about: 'A list of important changes: what was done, by whom and when.', tasks: [{ title: 'Find out who changed something', steps: ['Choose the kind of record.', 'Choose the action.', 'Open Details on the line to see what changed.'] }] },
  'ai-usage': {
    about: 'How much the AI features are used and what they cost.',
    parts: [
      { find: 'This month', text: 'Choose the dates.' },
      { find: 'All features', text: 'Show one feature only, for example screenshot reading.' },
      { find: 'Export CSV', text: 'Downloads the list.' },
    ],
    words: [['Tokens', 'How AI use is measured. More text or pictures means more tokens.']],
  },
  'error-console': {
    about: 'Technical errors the system caught. Mostly for the support team.',
    parts: [{ find: 'All statuses', text: 'Show only new, acknowledged or resolved errors.' }, { find: 'All sources', text: 'Show errors from the server or from the website.' }],
  },
  'system-health': { about: 'Shows if the system is up and how busy it is, and lets you announce maintenance.', tasks: [{ title: 'Announce maintenance', steps: ['Switch Maintenance mode on.', 'Write the message people should see.', 'Click Save. Switch it off when you are done.'] }] },
  'data-cleanup': { about: 'Removes test data so real data can go in. It only works on a test database, and removed data does not come back.' },
  'aprodac-vault': {
    about: 'Documents shared between your company and Aprodac, who build this software.',
    parts: [{ find: 'Search document title', text: 'Find a document.' }, { find: 'Upload document', text: 'Shares a file with Aprodac.' }],
  },
};

/** The first pages a new person should see, by role. */
export const FIRST_STEPS: Record<'Admin' | 'Operator', { page: string; why: string }[]> = {
  Operator: [
    { page: 'home', why: 'See what needs doing today' },
    { page: 'trips', why: 'Create and follow a trip' },
    { page: 'monthly-trips', why: 'Plan the contract trips' },
    { page: 'live-map', why: 'Find any truck' },
    { page: 'check-timestamp', why: 'Check the drivers’ times' },
    { page: 'quotations', why: 'Look up a price' },
    { page: 'documents', why: 'Keep papers from expiring' },
  ],
  Admin: [
    { page: 'home', why: 'See what needs doing today' },
    { page: 'trips', why: 'Create and follow a trip' },
    { page: 'quotations', why: 'Set the prices' },
    { page: 'invoices', why: 'Bill your customers' },
    { page: 'expenses', why: 'Record your costs' },
    { page: 'driver-pay', why: 'Pay the drivers' },
    { page: 'users', why: 'Add your team' },
    { page: 'system-settings', why: 'Fill in the company details' },
  ],
};
