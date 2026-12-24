export class InstructionConfig {

  private _i18n: { [key: string]: string };
  private _instruction: { [key: string]: string[] } = {
    conveyor: ['forward', 'reverse', 'send'],
    elevator: ['changeLayer', 'pickup', 'send'],
    railCar: ['move', 'pickup', 'send'],
    rgv: ['97', '98', '99', '100']
  };

  constructor() {
    this._i18n = {
      'LanewayVirtual': 'routes.device.types.laneway.instructions.virtual',
      'ConveyorReceive': 'routes.device.types.conveyor.instructions.receive',
      'ElevatorCarEnter': 'routes.device.types.elevator.instructions.carEnter',
      'ElevatorCarExit': 'routes.device.types.elevator.instructions.carExit',
      'RgvMove': 'routes.device.types.railCar.instructions.move',
      'RgvPickup': 'routes.device.types.railCar.instructions.pickup',
      'RgvSend': 'routes.device.types.railCar.instructions.send'
    };
    for (const key in this._instruction) {
      for (const item of this._instruction[key]) {
        this._i18n[`${key.replace(key[0], key[0].toUpperCase())}${item.replace(item[0], item[0].toUpperCase())}`] = `routes.device.types.${key}.instructions.${item}`;
      }
    }
  }

  public get i18n() {
    return this._i18n;
  }

  public get instruction() {
    return this._instruction;
  }
}

const typeKeys = new InstructionConfig().i18n;

/** 设备指令类型的文案键；没有登记的类型原样返回 */
export const instructionTypeKey = (type: string): string => typeKeys[type] ?? type;
