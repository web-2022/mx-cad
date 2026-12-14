// A plausible projected extent is a hint only. Never infer a CRS or scale geometry.
export function suggestsMeters(text: string): boolean {
    const header = text.split(/\r?\n\s*0\s*\r?\nENDSEC/i, 1)[0];
    const fields = header.split(/\r?\n/).map(line => line.trim());
    const value = (name: string, code: string) => {
        const i = fields.indexOf('$' + name);
        if (i < 0) return undefined;
        for (let j = i + 1; j < fields.length && fields[j] !== '9'; j += 2)
            if (fields[j] === code && fields[j+1]) return Number(fields[j+1]);
    };
    if ((value('INSUNITS','70') ?? 0) !== 0 || value('MEASUREMENT','70') !== 1) return false;
    const [x,y,X,Y] = ['EXTMIN','EXTMAX'].flatMap(key =>
        ['10','20'].map(code => value(key,code) ?? NaN));
    return x >= 100000 && x < X && X <= 900000 && y >= 1000000 && y < Y && Y <= 10000000;
}
