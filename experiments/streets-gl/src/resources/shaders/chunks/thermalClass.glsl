// What a surface is made of. Kept in the metalness channel, which nothing here uses
#define THERMAL_GROUND 1.
#define THERMAL_ROOF 2.
#define THERMAL_WALL 3.
#define THERMAL_GLASS 4.
#define THERMAL_TREE 5.
#define THERMAL_ROAD 6.
#define THERMAL_WATER 7.
#define THERMAL_PAVING 8.
#define THERMAL_METAL 9.
#define THERMAL_RUBBLE 10.
#define THERMAL_GREENHOUSE 11.
#define encodeThermalClass(id) ((id) / 16.)
#define decodeThermalClass(value) floor((value) * 16. + 0.5)
