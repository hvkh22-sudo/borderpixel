# 12-month cash model per price scenario; all inputs are assumptions (documented in the doc).
SCEN = {
 'A current proposal': dict(m=6.99, y=34.99, l=59.99, conv=0.030, mix=(0.35,0.50,0.15)),
 'B value':            dict(m=4.99, y=29.99, l=49.99, conv=0.036, mix=(0.35,0.50,0.15)),
 'C premium':          dict(m=8.99, y=44.99, l=79.99, conv=0.024, mix=(0.35,0.50,0.15)),
}
INSTALLS = {'conservative':2000,'base':10000,'optimistic':40000}
CHURN=0.10; REFUND=0.03; STORE=0.15
def run(p, installs):
    active_monthly=0.0; cash=0.0; month12=0.0; payers=0
    for month in range(1,13):
        new = installs*p['conv']; payers += new
        nm, ny, nl = (new*x for x in p['mix'])
        active_monthly = active_monthly*(1-CHURN) + nm
        gross = active_monthly*p['m'] + ny*p['y'] + nl*p['l']
        net = gross*(1-REFUND)*(1-STORE)
        net -= max(0, gross-2500)*0.01  # RevenueCat 1% above $2.5k MTR
        cash += net
        if month==12: month12=net
    return cash, month12, payers
for name,p in SCEN.items():
    row=[name]
    for k,i in INSTALLS.items():
        c,m12,pay=run(p,i); row.append(f"{k}: 12-mo net ${c:,.0f}, month-12 net ${m12:,.0f}, payers {pay:,.0f}")
    print(' | '.join(row))
    # net per payer
    netm=p['m']*0.85; nety=p['y']*0.85; netl=p['l']*0.85
    print(f"   net per sale: monthly {netm:.2f}, annual {nety:.2f}, lifetime {netl:.2f}; lifetime/annual {p['l']/p['y']:.2f}x")
# break-even conversion for B and C to match A (base)
import math
a,_,_=run(SCEN['A current proposal'],10000)
for n in ['B value','C premium']:
    p=dict(SCEN[n]); lo,hi=0.001,0.2
    for _ in range(60):
        mid=(lo+hi)/2; p['conv']=mid
        if run(p,10000)[0]<a: lo=mid
        else: hi=mid
    print(n,'needs conversion',round(hi*100,2),'% to match A base 12-mo cash')
