/**
 * What each page is for, in plain words: read in Help (the ? beside a page's title) and walked
 * through on the page itself. By route. No React Native imports, so the test can read it.
 */
export interface GuidePart {
  /** A name registered with useTourPart / <TourPart> (top bar buttons: `action:<label>`). */
  part: string;
  title: string;
  text: string;
}
export interface GuideTask { title: string; steps: string[] }
export interface PageGuide {
  title: string;
  area: string;
  about: string;
  /** The dashboard page id its training videos are filed under (LearningVideo.pages). */
  videos?: string;
  /** In the order "Show me around" visits them; what isn't on screen is skipped. */
  parts?: GuidePart[];
  tasks?: GuideTask[];
  words?: [word: string, meaning: string][];
  /** Opened from another page (needs a record), so the guide list can't open it by itself. */
  detail?: boolean;
}

const SEARCH = (text: string): GuidePart => ({ part: 'search', title: 'Search', text });
const FILTERS = (text: string): GuidePart => ({ part: 'filters', title: 'Filters', text });
const TOTAL = (text: string): GuidePart => ({ part: 'hero', title: 'The numbers', text });
const ADD = (label: string, text: string): GuidePart => ({ part: `action:${label}`, title: label, text });

export const PAGE_GUIDES: Record<string, PageGuide> = {
  '/': {
    title: 'Home', area: 'Start here', videos: 'home',
    about: 'Your day at a glance: what needs you now, and where the trucks are.',
    parts: [
      { part: 'menu', title: 'Menu', text: 'All pages are in here. Type in “Go to…” to find one.' },
      { part: 'action:Search trips', title: 'Search trips', text: 'Find a trip by its number, customer, driver or truck.' },
      { part: 'bell', title: 'Notifications', text: 'News from drivers and what is left to do. A red dot means something is unread.' },
      { part: 'needs', title: 'Needs you', text: 'What is waiting for you, most important first. Tap a card to see its trips.' },
      { part: 'sets', title: 'Monthly & Extra', text: 'Today’s monthly and extra trips, and how far each one is.' },
      { part: 'live', title: 'Live trips', text: 'Trucks on the road now, late ones first. Map opens the live map.' },
      { part: 'new-trip', title: 'The + button', text: 'Creates a trip. It is on every main page.' },
    ],
    tasks: [
      { title: 'Start your day', steps: ['Look at Needs you. Open each card, from the top down.', 'Check the late trucks under Live trips and call the driver if needed.', 'Send the photos waiting in Photos to send.'] },
    ],
    words: [['Extra', 'A single trip outside the monthly contract.'], ['No GPS', 'The truck has stopped telling us where it is.'], ['Free to book', 'Trucks with no trip right now.']],
  },
  '/trips': {
    title: 'Trips', area: 'Start here', videos: 'trips',
    about: 'Every trip: who drives, which truck, where to, and how far it is.',
    parts: [
      SEARCH('Type a trip number, customer, driver, truck or place. The building icon shows only the companies you pick.'),
      { part: 'views', title: 'Now, Schedule, History', text: 'Now is what is running or late. Schedule is one day at a time. History is finished trips.' },
      ADD('Monthly sets', 'The trips of monthly contracts, day by day.'),
      ADD('New trip', 'Creates a trip.'),
    ],
    tasks: [
      { title: 'Create a trip', steps: ['Tap +.', 'Pick the customer and the route. The price comes from the quotation.', 'Tap Continue and pick the pickup time.', 'Tap Continue and pick the driver and the truck.', 'Tap Review trip, check it, and create it.'] },
      { title: 'Repeat trips on another day', steps: ['Open Schedule and pick the day to copy.', 'Tap Repeat trips.', 'Pick the trips and the new days, and change drivers where needed.', 'Create them.'] },
      { title: 'Delete a trip', steps: ['Open the trip.', 'Tap the three dots at the top.', 'Tap Delete trip. It stays in the Recycle bin, so you can bring it back.'] },
    ],
    words: [['Dispatch', 'Sending the trip to the driver.'], ['3PL', 'Another company’s truck doing the trip for us.'], ['POD', 'Proof of delivery: the signed paper or photo.']],
  },
  '/create-trip': {
    title: 'New trip', area: 'Start here', videos: 'trips',
    about: 'Make a trip in three steps: the job, when, and who.',
    parts: [
      { part: 'steps', title: 'Three steps', text: 'Job, When and Who. Tap an earlier step to go back. Nothing you typed is lost.' },
      { part: 'form', title: 'Fill this in', text: 'Start at the top: the customer first, then the route. Most of the rest fills in by itself.' },
      { part: 'money', title: 'The money', text: 'What the customer pays and what is left after the driver. It updates as you go.' },
    ],
    tasks: [
      { title: 'Create a trip', steps: ['Pick the customer, then one of their quotations or a route.', 'Tap Continue and pick the pickup time.', 'Tap Continue and pick the driver and the truck.', 'Tap Review trip. Check it and create it.'] },
      { title: 'Copy an earlier trip', steps: ['On the first step, tap Same as a recent trip.', 'Tap Use on the one you want.', 'Change what is different and go on.'] },
      { title: 'Choose the driver later', steps: ['On the last step, tap Assign later.', 'Finish the trip. Home shows it under No driver or truck until someone is picked.'] },
      { title: 'Add an extra charge', steps: ['On the first step, tap + Add extra charge.', 'Type the amount and what the driver gets.', 'Tap Add charge.'] },
    ],
    words: [['Quotation', 'The agreed price for a route.'], ['Transit time', 'How long the drive should take.'], ['Margin', 'The price minus what the driver gets.'], ['AWB', 'The customer’s own shipment number.']],
  },
  '/trip-details': {
    title: 'Trip', area: 'Start here', videos: 'trips', detail: true,
    about: 'Everything about one trip: the map, stops, times, photos and papers.',
    parts: [
      { part: 'trip-back', title: 'Back', text: 'Back to where you came from.' },
      { part: 'trip-more', title: 'More', text: 'Edit the trip, share the tracking link, send it to the driver, or cancel it.' },
      { part: 'trip-next', title: 'Next step', text: 'Moves the trip on by hand, for when the driver has not done it in their app.' },
    ],
    tasks: [
      { title: 'Send the customer an update', steps: ['Tap Send status.', 'Check the photos and the message.', 'Pick who it goes to and send it on WhatsApp.'] },
      { title: 'Fix a wrong time', steps: ['Open Stops and tap Edit times.', 'Set when the truck arrived and when it left.', 'Tap Save.'] },
      { title: 'Send the tracking link', steps: ['Tap the three dots at the top.', 'Tap Customer tracking link.', 'Send it. The customer sees the truck on a map.'] },
      { title: 'Change the route, price or date', steps: ['Tap the three dots at the top.', 'Tap Edit trip.', 'Change it and tap Save changes.'] },
    ],
    words: [['ARRIVED / LEFT', 'When the truck reached the stop, and when it drove away.'], ['POD', 'Proof of delivery: the signed paper or photo.'], ['Co-driver', 'A second driver on the same trip.']],
  },
  '/needs-action': {
    title: 'Needs you', area: 'Start here', videos: 'check-timestamp', detail: true,
    about: 'All trips waiting for the same thing. Work from the top down; a trip leaves the list when it is done.',
    tasks: [
      { title: 'Check a photo’s time', steps: ['On Home, tap Check timestamp and open the first trip.', 'Compare the time on the screenshot with ARRIVED and LEFT.', 'Correct it if it is wrong, then save. The next one opens.'] },
      { title: 'Send photos to the customer', steps: ['On Home, tap Photos to send and open a trip.', 'Check the pictures and the message.', 'Send it. The number goes down by one.'] },
      { title: 'A trip nobody started in the app', steps: ['On Home, tap Not recorded.', 'Open the trip and say what really happened.'] },
    ],
    words: [['Timestamp', 'The date and time something happened.']],
  },
  '/monthly-sets': {
    title: 'Monthly sets', area: 'Start here', videos: 'monthly-trips',
    about: 'All trucks of a monthly customer for one day, with the extra trips beside them.',
    parts: [
      { part: 'set-mode', title: 'Monthly or Extra', text: 'Monthly is the contract trips. Extra is single trips.' },
      { part: 'set-bar', title: 'Customer and day', text: 'Pick the customer on the left. The arrows go to the day before or after.' },
    ],
    tasks: [
      { title: 'Send the day’s set on WhatsApp', steps: ['Pick the customer and the day.', 'Tap Send set on WhatsApp.', 'Pick the group and send.'] },
      { title: 'Repeat a set on other days', steps: ['Tap Repeat on other days.', 'Pick the trips and the days, or Next 7 days.', 'Change the driver where it is different and create them.'] },
    ],
    words: [['Set', 'All the trucks a customer needs for one day.']],
  },
  '/ledger': {
    title: 'Trip ledger', area: 'Start here', videos: 'trips',
    about: 'Every trip in order of its number, month by month, like the trip book.',
    tasks: [{ title: 'Find an old trip', steps: ['Type its number, customer, driver or truck.', 'Not there? Tap Search all time.'] }],
  },
  '/orders': {
    title: 'Orders', area: 'Start here', videos: 'job-orders',
    about: 'What customers ordered: transport and other services, from the request until it is done.',
    parts: [TOTAL('Open orders, what we earn on them, and how many need you.'), FILTERS('Show only open orders, or the ones that need attention.'), SEARCH('Find an order by its number, customer or reference.')],
    tasks: [{ title: 'Give a job its driver and truck', steps: ['Open the order.', 'Tap the trip or service that has nobody yet.', 'Pick the driver and the truck.'] }],
    words: [['Margin', 'The price minus what it costs us.']],
  },
  '/drivers': {
    title: 'Drivers', area: 'Start here', videos: 'drivers',
    about: 'All drivers: who is free, who is on a trip, and how to reach them.',
    parts: [
      { part: 'filters', title: 'Who is free', text: 'Tap Available, On trip or Offline to see only those drivers.' },
      SEARCH('Find a driver by name or phone number.'),
      ADD('Add driver', 'Adds a new driver.'),
    ],
    tasks: [
      { title: 'Add a driver', steps: ['Tap + at the top.', 'Type the name, mobile number and licence number.', 'Under App login, type a password. The driver signs in with their phone number and this password.', 'Save, then add the photos of their papers.'] },
      { title: 'A driver can’t sign in', steps: ['Open the driver and tap the pencil.', 'Under App login, type a new password and save.', 'Tell the driver the new password.'] },
    ],
    words: [['Iqama', 'The residence permit.']],
  },
  '/driver-details': {
    title: 'Driver', area: 'Start here', videos: 'drivers', detail: true,
    about: 'One driver: where they are, their trips, pay and papers.',
    tasks: [
      { title: 'Call or message the driver', steps: ['Use the call or WhatsApp button under the name.'] },
      { title: 'Add or renew a paper', steps: ['Open the documents tab.', 'Tap Add or update documents.', 'Take a photo and set the expiry date.'] },
    ],
  },
  '/leave': {
    title: 'Driver leave', area: 'Start here', videos: 'driver-availability',
    about: 'Days off that drivers ask for in their app. You say yes or no.',
    parts: [TOTAL('How many requests wait for you, and who is off today.'), FILTERS('Requests are the ones waiting for an answer.'), SEARCH('Find one driver’s leave.')],
    tasks: [{ title: 'Answer a request', steps: ['Open Requests.', 'Check the days.', 'Tap Approve or Don’t approve. You can add a note for the driver.'] }],
  },
  '/notifications': {
    title: 'Notifications', area: 'Start here', videos: 'notifications',
    about: 'News from drivers, what is left to do, and what happened.',
    parts: [{ part: 'note-tabs', title: 'Three lists', text: 'From drivers is photos and messages. To do is what needs you. Activity is everything else.' }],
  },
  '/feedback': {
    title: 'Feedback', area: 'Start here', videos: 'feedback',
    about: 'Tell us when something does not work, or what would help. We answer here.',
    tasks: [{ title: 'Send feedback', steps: ['Tap +.', 'Say what went wrong, or what would help.', 'Add a picture of the screen and tap Send.'] }],
  },

  '/fleet-map': {
    title: 'Fleet map', area: 'Fleet', videos: 'live-map',
    about: 'Every truck on a live map.',
    tasks: [
      { title: 'Find a truck', steps: ['Type its plate, its driver or a city in the search box.', 'Tap it in the list. The map moves to it.'] },
      { title: 'Find trucks near a place', steps: ['Type the city or address.', 'Pick the place. The nearest trucks come first.'] },
      { title: 'Know what the colours mean', steps: ['Open Map options.', 'Tap How to read the map.'] },
    ],
  },
  '/fuel': {
    title: 'Fuel log', area: 'Fleet', videos: 'expenses',
    about: 'What each truck spends on diesel, and which trucks use too much.',
    parts: [TOTAL('Money and litres for the days you pick. A warning shows trucks that use more than they should.'), ADD('Add fuel fill', 'Adds a fill.')],
    tasks: [{ title: 'Add a fill', steps: ['Tap + and pick the truck.', 'Type the litres. The price fills in by itself.', 'Type the odometer and tap Save fill.'] }],
    words: [['Odometer', 'The total kilometres the truck has driven.']],
  },
  '/transit': {
    title: 'Transit times', area: 'Fleet', videos: 'transit-times',
    about: 'How long each route should take, and how long it really takes.',
    parts: [{ part: 'transit-kpis', title: 'The numbers', text: 'How many routes there are, how many have a time set, and how many run late.' }, SEARCH('Find a route by place, customer or quotation number.')],
    tasks: [{ title: 'Set the time for a route', steps: ['Find the route.', 'Tap the way out or the way back.', 'Set the time and save.'] }],
    words: [['TT', 'Transit time: how long the drive should take.'], ['Actual avg', 'How long it really took, on average.']],
  },
  '/vehicles': {
    title: 'Vehicles', area: 'Fleet', videos: 'vehicles',
    about: 'All trucks: which are free, on a trip, or in the workshop.',
    parts: [FILTERS('Show only trucks that are available, on a trip or in maintenance. The row below filters by size.'), SEARCH('Find a truck by its plate or type.'), ADD('Add vehicle', 'Adds a truck.')],
    tasks: [
      { title: 'Add a truck', steps: ['Tap + at the top.', 'Type the plate number and pick the type.', 'Pick its driver and save.'] },
      { title: 'Change a truck’s driver', steps: ['Open the truck.', 'Tap its driver, or Assign if it has none.', 'Pick the new driver.'] },
    ],
  },
  '/third-party': {
    title: '3rd party fleet', area: 'Fleet', videos: 'third-party',
    about: 'Other companies whose trucks we rent.',
    parts: [FILTERS('Active companies are the ones you can pick for a trip.'), SEARCH('Find a company by name, contact or phone.'), ADD('Add carrier', 'Adds a company.')],
    tasks: [{ title: 'Give a trip to another company', steps: ['Create the trip as usual.', 'On the last step, pick 3PL partner.', 'Pick the company and type what they charge.'] }],
    words: [['Carrier', 'A transport company we rent trucks from.'], ['3PL', 'The same thing: another company doing the trip.']],
  },
  '/maintenance': {
    title: 'Maintenance', area: 'Fleet', videos: 'maintenance',
    about: 'Which trucks are in the workshop, which need service soon, and what it cost.',
    parts: [TOTAL('Trucks in the workshop now, service that is late or due soon, and the cost this month.'), { part: 'segments', title: 'The lists', text: 'Switch between the workshop, what is due, and past jobs.' }, ADD('Add a service', 'Adds a service or a repair.')],
    tasks: [
      { title: 'Send a truck to the workshop', steps: ['Tap + and pick the truck.', 'Pick the type of job and where the truck is now.', 'Tap Save maintenance.'] },
      { title: 'A truck is fixed', steps: ['Find it in the workshop list.', 'Tap Back on road.', 'Fill in the cost and save.'] },
    ],
  },

  '/quotations': {
    title: 'Quotations', area: 'Finance', videos: 'quotations',
    about: 'The agreed price for each customer, route and truck size.',
    parts: [SEARCH('Find a price by place or customer.'), ADD('Rate finder', 'Type a route to compare every price you have for it.'), ADD('New quotation', 'Adds a price.')],
    tasks: [
      { title: 'Add a price', steps: ['Tap + at the top.', 'Pick the customer, the route and the truck.', 'Type the rate and the driver payout, then save.'] },
      { title: 'Answer “what do you charge?”', steps: ['Open the Rate finder.', 'Type where the truck loads and where it goes.', 'Compare the prices.'] },
    ],
    words: [['Rate', 'What the customer pays.'], ['Driver payout', 'What the driver gets for the trip.']],
  },
  '/quotation-details': {
    title: 'Quotation', area: 'Finance', videos: 'quotations', detail: true,
    about: 'One agreed price, its past prices, and the trips that used it.',
    tasks: [{ title: 'Change the price', steps: ['Tap the pencil at the top.', 'Type the new rate and save. The old price stays in Price history.'] }, { title: 'Make a trip from it', steps: ['Tap Create trip.', 'The customer, route and price are already filled in.'] }],
  },
  '/invoices': {
    title: 'Invoices', area: 'Finance', videos: 'invoices',
    about: 'What customers owe you, and trips that are ready to bill.',
    parts: [TOTAL('What customers owe in total, what is late, and what came in this month.'), FILTERS('Show only unpaid, overdue, draft or paid invoices.'), SEARCH('Find an invoice by its number or customer.'), ADD('New invoice', 'Makes an invoice.')],
    tasks: [
      { title: 'Make an invoice', steps: ['Tap +, or tap Bill under Ready to bill.', 'Pick the customer and check the trips.', 'Check the dates and VAT.', 'Tap Save & approve.'] },
      { title: 'Record a payment', steps: ['Open the invoice.', 'Tap Record payment.', 'Type the amount and pick the account it came into.', 'Tap Save payment.'] },
      { title: 'Send it to the customer', steps: ['Open the invoice.', 'Tap WhatsApp or Share.'] },
    ],
    words: [['Draft', 'Not final yet. You can still change or delete it.'], ['Void', 'Cancelled. Its trips can be billed again.'], ['Balance due', 'What is still to be paid.']],
  },
  '/invoice-layout': {
    title: 'Invoice layout', area: 'Finance',
    about: 'How the printed invoice looks: letterhead, stamp and company details. Only Admins can change it.',
    tasks: [{ title: 'Change the letterhead', steps: ['Pick the new picture.', 'Tap Preview PDF and check it.', 'Tap Save.'] }],
  },
  '/zatca': {
    title: 'ZATCA e-invoicing', area: 'Finance', videos: 'zatca',
    about: 'Connects your invoices to the Saudi tax authority. Only Admins can open it.',
    words: [['ZATCA', 'The Saudi tax authority.'], ['OTP', 'A one-time code you get from the Fatoora website.']],
  },
  '/profit': {
    title: 'Profit', area: 'Finance', videos: 'trip-profitability',
    about: 'Where you earn and where you lose, by customer, truck, trip, route and driver.',
    tasks: [{ title: 'Find what loses money', steps: ['Pick the days at the top.', 'Open Customers, Trucks or Routes.', 'Tap one to see where the money goes.'] }],
    words: [['Margin', 'What is left of the price after the costs.']],
  },
  '/finance': {
    title: 'Finance overview', area: 'Finance',
    about: 'The company’s money on one page: what there is, what is owed, and what to do about it.',
    tasks: [
      { title: 'Check the company in a minute', steps: ['Look at Cash and bank, and what is owed both ways.', 'Look at Profit and its arrow: up or down on the period before.', 'Open the first lines under What needs you.'] },
      { title: 'See another period', steps: ['Tap the period above Profit.', 'Pick a month, quarter or year. The cards on top always show today.'] },
    ],
    words: [['Kept', 'What is left of the money billed after every cost: trips, trucks and salaries.'], ['Late', 'Past the day it should have been paid.'], ['Not billed yet', 'Finished trips with no invoice.']],
  },
  '/finance-reports': {
    title: 'Financial reports', area: 'Finance', videos: 'profit-and-loss',
    about: 'The books: profit, what you own and owe, cash, and VAT.',
    words: [
      ['Profit & loss', 'What came in, what went out, and what is left.'], ['Balance sheet', 'What the company owns and owes on one day.'],
      ['Cash flow', 'Money that really came in and went out.'], ['Trial balance', 'Every account and its total, for the accountant.'], ['VAT return', 'The numbers for the tax report.'],
    ],
  },
  '/bills': {
    title: 'Bills to pay', area: 'Finance', videos: 'bills',
    about: 'What you owe suppliers, workshops and other companies.',
    parts: [TOTAL('What you owe in total, what is late, and what waits for approval.'), FILTERS('Show only late, draft or paid bills.'), SEARCH('Find a bill by its number or supplier.'), ADD('New bill', 'Adds a bill you received.')],
    tasks: [
      { title: 'Add a bill', steps: ['Tap +.', 'Pick the supplier and type the dates from their invoice.', 'Type what it is for and the amount, then save.'] },
      { title: 'Pay a bill', steps: ['Open it. If it is a draft, tap Approve bill first.', 'Tap Pay this bill.', 'Check the amount and pick the account.', 'Tap Pay.'] },
    ],
  },
  '/driver-pay': {
    title: 'Driver pay', area: 'Finance', videos: 'driver-pay',
    about: 'What you owe each driver for finished trips.',
    parts: [TOTAL('What you owe all drivers, and cash you gave them early.'), { part: 'segments', title: 'Owed and Paid', text: 'Owed is who still gets money. Paid is what you already paid.' }],
    tasks: [{ title: 'Pay a driver', steps: ['Open Owed and tap the driver.', 'Check the trips.', 'Under Take back advances, check what comes off.', 'Pick the account and tap Pay.'] }],
    words: [['Advance', 'Money given early. It comes off the next pay.']],
  },
  '/advances': {
    title: 'Advances', area: 'Finance', videos: 'advances',
    about: 'Money given or received early, and how much is still open.',
    parts: [TOTAL('What is still open with drivers and suppliers, and what customers paid you early.'), { part: 'segments', title: 'The lists', text: 'Open means it is not used up yet.' }, ADD('New advance', 'Records an advance.')],
    tasks: [{ title: 'Give a driver cash', steps: ['Tap + and pick Driver.', 'Pick the driver and type the amount.', 'Save. It comes off their next trip pay.'] }],
  },
  '/bank': {
    title: 'Bank & cash', area: 'Finance', videos: 'bank-accounts',
    about: 'How much is in each bank and cash account.',
    parts: [TOTAL('All your money on the books, and what came in and went out this month.'), ADD('Move money', 'Moves money from one account to another.')],
    tasks: [{ title: 'Move money between accounts', steps: ['Tap Move money.', 'Pick the account it leaves and the one it goes to.', 'Type the amount and save.'] }],
    words: [['Not reconciled', 'Not yet checked against the bank statement.']],
  },
  '/expenses': {
    title: 'Expenses', area: 'Finance', videos: 'expenses',
    about: 'Everything you spent: tolls, tyres, fees, rent and more.',
    parts: [TOTAL('What you spent in the days you pick, and on what.'), SEARCH('Find an expense by who was paid, truck, driver or trip.'), { part: 'add-tiles', title: 'Add a cost', text: 'Expense is for tolls, fees and rent. The others are for truck costs, service and fuel.' }],
    tasks: [
      { title: 'Add an expense', steps: ['Under the total, tap Expense.', 'Type the amount and pick what it was for.', 'Pick the trip or truck it belongs to.', 'Take a photo of the receipt and save.'] },
      { title: 'Mark one as paid', steps: ['Open the expense.', 'Tap Mark as paid.', 'Pick the account and tap Save payment.'] },
    ],
    words: [['Pending', 'Not paid yet.']],
  },

  '/reports': {
    title: 'Reports', area: 'Records', videos: 'reports',
    about: 'How yesterday went, and sheets you can send to customers.',
    parts: [{ part: 'report-day', title: 'Yesterday', text: 'How many trips ran and how many were late. Tap it to see which.' }],
    tasks: [
      { title: 'Send a customer their trip sheet', steps: ['Tap Trip sheet.', 'Pick the customer and the days.', 'Check the preview and send it.'] },
      { title: 'See who is often late', steps: ['Tap Drivers often late.', 'Open a driver to see their trips.'] },
    ],
  },
  '/documents': {
    title: 'Documents', area: 'Records', videos: 'documents',
    about: 'Papers of drivers, trucks and the company, and when they run out.',
    parts: [FILTERS('How many papers expired, are missing or run out soon. Tap one to see only those.'), SEARCH('Find a driver, truck or paper.')],
    tasks: [{ title: 'Renew a paper', steps: ['Open the driver’s or truck’s folder.', 'Tap the paper, then Change.', 'Take a photo and set the new expiry date.'] }],
  },
  '/customers': {
    title: 'Customers', area: 'Records', videos: 'customers',
    about: 'The companies you drive for, with their contacts and prices.',
    parts: [FILTERS('Active customers are the ones you can pick for a trip.'), SEARCH('Find a customer by name.'), ADD('Add customer', 'Adds a company.')],
    tasks: [
      { title: 'Add a customer', steps: ['Tap + at the top.', 'Type the company name and VAT number.', 'Add a contact and save.'] },
      { title: 'Set their WhatsApp group', steps: ['Open the customer.', 'Tap the WhatsApp group line.', 'Paste the group link. Updates then go to that group.'] },
    ],
  },
  '/customer-details': {
    title: 'Customer', area: 'Records', videos: 'customers', detail: true,
    about: 'One customer: trips, prices, invoices and places.',
    tasks: [{ title: 'Share a page with all their trucks', steps: ['Find the all-trucks link on this page.', 'Tap Send on WhatsApp. They see their trucks live.'] }],
  },
  '/links': {
    title: 'Customer links', area: 'Records', videos: 'trips',
    about: 'Tracking links you sent to customers: who opened them, and until when they work.',
    tasks: [
      { title: 'Stop a link', steps: ['Open the link.', 'Tap Turn off now.'] },
      { title: 'Make a link last longer', steps: ['Open the link.', 'Tap a new date under Link works until.'] },
    ],
    words: [['ETA', 'When the truck should arrive.']],
  },

  '/user-management': {
    title: 'Users', area: 'Settings', videos: 'users',
    about: 'Who can sign in, in the office and in the driver app.',
    parts: [FILTERS('Office users, or drivers and whether they have a password.'), SEARCH('Find a person.')],
    tasks: [{ title: 'Add an office user', steps: ['You need to be an Admin. Tap + at the top.', 'Type the name, username and password.', 'Pick Operator or Admin and save.'] }],
    words: [['Operator', 'Runs the trips. Can’t add or change office users.'], ['Admin', 'Can do everything.']],
  },
  '/push-log': {
    title: 'Push log', area: 'Settings',
    about: 'Whether the messages sent to phones arrived. Only Admins can open it.',
    words: [['Push', 'A message that pops up on the phone.']],
  },
  '/recycle-bin': {
    title: 'Recycle bin', area: 'Settings', videos: 'recycle-bin',
    about: 'What was deleted: trips, drivers, trucks and customers.',
    tasks: [{ title: 'Bring something back', steps: ['Find it in the list.', 'Tap Restore. It goes back to where it was.'] }],
  },
  '/profile': {
    title: 'Profile', area: 'Settings',
    about: 'Your own details, your password, and signing out.',
    tasks: [{ title: 'Change your password', steps: ['Tap Change password.', 'Type the old one, then the new one twice.', 'Save.'] }],
  },
};

export const AREAS = ['Start here', 'Fleet', 'Finance', 'Records', 'Settings'];
/** The first pages to learn, on Home. */
export const FIRST_STEPS = ['/', '/trips', '/create-trip', '/monthly-sets', '/drivers', '/vehicles'];

export const guideFor = (path: string): PageGuide | undefined => PAGE_GUIDES[path];
